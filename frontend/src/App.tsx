import { BrowserRouter, Link, Route, Routes } from "react-router-dom";
import { Shield } from "lucide-react";
import { UploadPage } from "./pages/UploadPage";
import { DownloadPage } from "./pages/DownloadPage";

const API_BASE = import.meta.env.VITE_API_BASE_URL || "http://localhost:8000/api/v1";
const DOCS_URL = API_BASE.replace(/\/api\/v1\/?$/, "/api/docs/");

export default function App() {
  return (
    <BrowserRouter>
      <div className="min-h-screen bg-zinc-950 text-zinc-100">
        <header className="border-b border-zinc-900 bg-zinc-950/80 backdrop-blur">
          <div className="mx-auto flex max-w-4xl items-center justify-between px-4 py-3.5">
            <Link to="/" className="inline-flex items-center gap-2 font-semibold text-white">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-400">
                <Shield className="h-4 w-4" />
              </span>
              <span>DropVault</span>
            </Link>
            <a
              href={DOCS_URL}
              target="_blank"
              rel="noreferrer"
              className="rounded-lg border border-zinc-800 px-3 py-1.5 text-xs font-medium text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
            >
              API Docs
            </a>
          </div>
        </header>

        <main>
          <Routes>
            <Route path="/" element={<UploadPage />} />
            <Route path="/s/:token" element={<DownloadPage />} />
          </Routes>
        </main>
      </div>
    </BrowserRouter>
  );
}