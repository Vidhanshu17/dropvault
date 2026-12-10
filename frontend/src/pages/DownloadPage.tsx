import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import axios from "axios";
import {
  Download,
  Lock,
  Clock,
  FileText,
  Flame,
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
} from "lucide-react";
import {
  claimDownload,
  extractErrorMessage,
  formatBytes,
  getShareMetadata,
  type ShareMetadata,
} from "../api/client";

function formatCountdown(expiresAtIso: string): string {
  const diffMs = new Date(expiresAtIso).getTime() - Date.now();
  if (diffMs <= 0) return "Expired";
  const totalSec = Math.floor(diffMs / 1000);
  const d = Math.floor(totalSec / 86400);
  const h = Math.floor((totalSec % 86400) / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return d > 0 ? `${d}d ${pad(h)}:${pad(m)}:${pad(s)}` : `${pad(h)}:${pad(m)}:${pad(s)}`;
}

export function DownloadPage() {
  const { token } = useParams<{ token: string }>();

  const [meta, setMeta] = useState<ShareMetadata | null>(null);
  const [statusState, setStatusState] = useState<"loading" | "ready" | "gone" | "not_found">("loading");
  const [countdown, setCountdown] = useState("");

  const [password, setPassword] = useState("");
  const [claiming, setClaiming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [justBurned, setJustBurned] = useState(false);

  useEffect(() => {
    if (!token) return;
    setStatusState("loading");
    getShareMetadata(token)
      .then((data) => {
        setMeta(data);
        setCountdown(formatCountdown(data.expires_at));
        setStatusState("ready");
      })
      .catch((err) => {
        if (axios.isAxiosError(err) && err.response?.status === 410) {
          setStatusState("gone");
        } else {
          setStatusState("not_found");
        }
      });
  }, [token]);

  useEffect(() => {
    if (!meta) return;
    const timer = setInterval(() => {
      const next = formatCountdown(meta.expires_at);
      setCountdown(next);
      if (next === "Expired") setStatusState("gone");
    }, 1000);
    return () => clearInterval(timer);
  }, [meta]);

  const handleDownload = async () => {
    if (!token || !meta) return;
    setClaiming(true);
    setError(null);
    try {
      const res = await claimDownload(token, password);
      window.location.assign(res.download_url);

      setMeta((prev) =>
        prev
          ? {
              ...prev,
              download_count: prev.download_count + 1,
              remaining_downloads: res.remaining_downloads,
            }
          : prev
      );

      if (res.remaining_downloads === 0) {
        setJustBurned(true);
      }
    } catch (err) {
      if (axios.isAxiosError(err) && err.response?.status === 410) {
        setStatusState("gone");
      } else {
        setError(extractErrorMessage(err, "Download failed."));
      }
    } finally {
      setClaiming(false);
    }
  };

  if (statusState === "loading") {
    return (
      <div className="mx-auto max-w-md px-4 py-20 text-center text-sm text-zinc-400">
        Inspecting vault link...
      </div>
    );
  }

  if (statusState === "gone" || statusState === "not_found") {
    return (
      <div className="mx-auto max-w-md px-4 py-16">
        <div className="rounded-2xl border border-zinc-800 bg-zinc-900 p-8 text-center shadow-xl">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-rose-500/10 text-rose-400">
            {statusState === "gone" ? <Flame className="h-6 w-6" /> : <AlertTriangle className="h-6 w-6" />}
          </div>
          <h1 className="mt-4 text-xl font-bold text-white">
            {statusState === "gone" ? "Link Burned or Expired (410)" : "Link Not Found (404)"}
          </h1>
          <p className="mt-2 text-sm text-zinc-400">
            {statusState === "gone"
              ? "This file reached its download limit, expired, or was manually burned by the sender."
              : "Double-check the URL — no active file vault matches this token."}
          </p>
          <Link
            to="/"
            className="mt-6 inline-flex items-center gap-1.5 rounded-xl bg-zinc-800 px-4 py-2.5 text-xs font-semibold text-zinc-100 hover:bg-zinc-700"
          >
            <ArrowLeft className="h-4 w-4" /> Send a New File
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-lg px-4 py-12">
      <div className="rounded-2xl border border-zinc-800 bg-zinc-900/90 p-6 shadow-2xl">
        <div className="flex items-start gap-4">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-400">
            <FileText className="h-6 w-6" />
          </div>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-lg font-bold text-white">{meta?.filename}</h1>
            <p className="mt-0.5 text-xs text-zinc-400">
              {meta ? formatBytes(meta.size_bytes) : ""} • {meta?.mime_type}
            </p>
          </div>
        </div>

        <div className="mt-6 grid grid-cols-2 gap-3">
          <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-3">
            <div className="flex items-center gap-1.5 text-[11px] uppercase tracking-wider text-zinc-500">
              <Clock className="h-3.5 w-3.5" /> Expires In
            </div>
            <div className="mt-1 font-mono text-sm font-semibold text-amber-300">{countdown}</div>
          </div>

          <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-3">
            <div className="flex items-center gap-1.5 text-[11px] uppercase tracking-wider text-zinc-500">
              <Download className="h-3.5 w-3.5" /> Remaining Slots
            </div>
            <div className="mt-1 font-mono text-sm font-semibold text-emerald-400">
              {meta?.remaining_downloads === null ? "Unlimited" : meta?.remaining_downloads}
            </div>
          </div>
        </div>

        {justBurned ? (
          <div className="mt-6 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-center">
            <CheckCircle2 className="mx-auto h-6 w-6 text-emerald-400" />
            <p className="mt-2 text-sm font-semibold text-emerald-200">
              Download started — final slot claimed
            </p>
            <p className="mt-1 text-xs text-zinc-400">
              This link is now permanently exhausted and will return HTTP 410 Gone on any further attempt.
            </p>
          </div>
        ) : (
          <>
            {meta?.password_required && (
              <div className="mt-5">
                <label className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-zinc-300">
                  <Lock className="h-3.5 w-3.5 text-amber-400" /> Enter Passphrase to Unlock
                </label>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && handleDownload()}
                  placeholder="Passphrase required"
                  className="w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3.5 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-emerald-500 focus:outline-none"
                />
              </div>
            )}

            {error && (
              <div className="mt-4 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-300">
                {error}
              </div>
            )}

            <button
              type="button"
              disabled={claiming || (meta?.password_required && !password.trim())}
              onClick={handleDownload}
              className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 text-sm font-semibold text-white transition hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Download className="h-4 w-4" />
              {claiming ? "Signing 60s download URL..." : "Download File"}
            </button>
          </>
        )}

        <div className="mt-5 text-center">
          <Link to="/" className="text-xs text-zinc-500 hover:text-zinc-300">
            Powered by DropVault • Send your own expiring file
          </Link>
        </div>
      </div>
    </div>
  );
}