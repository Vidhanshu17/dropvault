# DropVault

**Expiring, direct-to-cloud file-sharing portal** built with Django REST Framework, PostgreSQL, React (TypeScript), and S3-compatible object storage (Backblaze B2 / RustFS).

Files stream directly between the browser and private cloud storage using 60-second AWS SigV4 pre-signed URLs—keeping backend server memory and bandwidth out of the file transfer path—while PostgreSQL enforces strict expiry windows, optional passphrases, and race-condition-safe download caps.

- **Live Demo:** https://dropvault-8pk9.vercel.app
- **Live Swagger API Docs:** https://dropvault-api-o69s.onrender.com/api/docs/
- **Health Check:** https://dropvault-api-o69s.onrender.com/health/

*(Note: The backend runs on Render's free tier; the first request after inactivity may take 30–50 seconds to cold-start.)*

---

## Architecture & Transfer Flow

```mermaid
sequenceDiagram
    actor Sender
    participant UI as React + Vite (Vercel)
    participant API as Django DRF (Render)
    participant DB as PostgreSQL (Supabase)
    participant S3 as Backblaze B2 (Private Bucket)
    actor Recipient

    Sender->>UI: Select file + expiry + max downloads
    UI->>API: POST /api/v1/uploads/init/ (metadata only)
    API->>DB: Create FileAsset & ShareLink (PENDING)
    API-->>UI: 60s SigV4 Pre-Signed PUT URL + management token
    UI->>S3: Direct PUT (file streams browser -> B2)
    S3-->>UI: 200 OK (ETag)
    UI->>API: POST /api/v1/uploads/complete/
    API->>DB: Verify object exists & mark ACTIVE
    API-->>UI: Public share link (/s/:token)

    Recipient->>UI: Open /s/:token & click Download
    UI->>API: POST /api/v1/shares/:token/download/
    API->>DB: Atomic UPDATE (downloads_count < max_downloads)
    DB-->>API: Slot claimed (or 410 Gone)
    API-->>UI: 60s SigV4 Pre-Signed GET URL
    UI->>S3: Direct GET download
```

---

## Core Engineering Highlights

| Challenge | Implementation |
| :--- | :--- |
| **Zero Server File Buffering** | Uploads (up to 100 MB) and downloads bypass Django/Gunicorn workers entirely via 60-second AWS SigV4 pre-signed `PUT`/`GET` URLs issued through `boto3`. |
| **Race-Condition-Safe Download Caps** | Concurrent requests against a 1-download link are serialized at the database layer using atomic conditional SQL updates (`downloads_count < max_downloads`), verified by multi-threaded `pytest` concurrency tests. |
| **Privacy-Safe Audit Trail** | Every download records timestamp, user-agent summary, and a salted SHA-256 hash of the requester IP (`IP_HASH_SALT`)—allowing sender audit visibility without storing raw IPs. |
| **Instant Burn & Orphan Cleanup** | Senders can immediately revoke links (`HTTP 410 Gone`) via a secret management token. Expired and burned objects are purged nightly by a GitHub Actions cron running `python manage.py purge_expired`, backed by B2 bucket lifecycle rules. |
| **File-Type & Access Controls** | Blocks executable file extensions, validates upload completion against object storage before activating links, and supports optional passphrase protection. |

---

## Tech Stack

- **Backend:** Python 3.12, Django, Django REST Framework, Gunicorn, `boto3`, `psycopg` (v3), `drf-spectacular` (OpenAPI/Swagger)
- **Database:** PostgreSQL 17 (Supabase Session Pooler in production; PostgreSQL container locally)
- **Object Storage:** Backblaze B2 S3-Compatible API (production); RustFS (local Docker dev)
- **Frontend:** React 18, TypeScript, Vite, Tailwind CSS, React Router
- **DevOps & CI/CD:** Docker, Docker Compose, GitHub Actions (CI `pytest` suite + scheduled purge cron), Render, Vercel

---

## Local Development

```bash
git clone [https://github.com/Vidhanshu17/dropvault.git](https://github.com/Vidhanshu17/dropvault.git)
cd dropvault

# 1. Start PostgreSQL, RustFS (local S3), and Django API
docker compose up -d --build

# 2. Run backend unit & concurrency tests
docker compose exec backend pytest -v

# 3. Start React frontend
cd frontend
npm install
npm run dev
```

- Frontend: `http://localhost:5173`
- API Docs: `http://localhost:8000/api/docs/`