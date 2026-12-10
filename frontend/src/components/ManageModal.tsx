import { useEffect, useState } from "react";
import { X, Flame, Copy, Check, RefreshCw, Activity, ShieldAlert } from "lucide-react";
import {
  extractErrorMessage,
  formatBytes,
  getShareAudit,
  revokeShare,
  type ShareAuditResponse,
} from "../api/client";
import type { SavedVault } from "../utils/vaultStore";

interface ManageModalProps {
  vault: SavedVault;
  onClose: () => void;
  onBurned: (token: string) => void;
}

export function ManageModal({ vault, onClose, onBurned }: ManageModalProps) {
  const [audit, setAudit] = useState<ShareAuditResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [burning, setBurning] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const shareUrl = `${window.location.origin}/s/${vault.token}`;

  const fetchAudit = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await getShareAudit(vault.token, vault.manageToken);
      setAudit(data);
    } catch (err) {
      setError(extractErrorMessage(err, "Unable to load audit log."));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void fetchAudit();
  }, [vault.token]);

  const handleCopy = async () => {
    await navigator.clipboard.writeText(shareUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleBurn = async () => {
    setBurning(true);
    setError(null);
    try {
      await revokeShare(vault.token, vault.manageToken);
      onBurned(vault.token);
      onClose();
    } catch (err) {
      setError(extractErrorMessage(err, "Failed to burn file."));
      setBurning(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="w-full max-w-lg rounded-2xl border border-zinc-800 bg-zinc-900 shadow-2xl">
        <div className="flex items-center justify-between border-b border-zinc-800 px-5 py-4">
          <div className="min-w-0">
            <h2 className="truncate text-base font-semibold text-zinc-100">{vault.filename}</h2>
            <p className="text-xs text-zinc-400">
              {formatBytes(vault.sizeBytes)} • Audit & Burn Control
            </p>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-4 p-5">
          <div className="flex items-center gap-2 rounded-xl border border-zinc-800 bg-zinc-950 p-2.5">
            <code className="flex-1 truncate text-xs text-emerald-400">{shareUrl}</code>
            <button
              onClick={handleCopy}
              className="inline-flex items-center gap-1 rounded-lg bg-zinc-800 px-2.5 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-700"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? "Copied" : "Copy"}
            </button>
          </div>

          {error && (
            <div className="flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
              <ShieldAlert className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {loading ? (
            <div className="py-8 text-center text-sm text-zinc-400">Loading audit events...</div>
          ) : audit ? (
            <>
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-3">
                  <div className="text-[11px] uppercase tracking-wider text-zinc-500">Status</div>
                  <div
                    className={`mt-1 text-sm font-semibold ${
                      audit.is_available ? "text-emerald-400" : "text-rose-400"
                    }`}
                  >
                    {audit.is_available ? "Active" : "Burned / Expired"}
                  </div>
                </div>
                <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-3">
                  <div className="text-[11px] uppercase tracking-wider text-zinc-500">Downloads</div>
                  <div className="mt-1 text-sm font-semibold text-zinc-100">
                    {audit.share.download_count} / {audit.share.max_downloads ?? "∞"}
                  </div>
                </div>
                <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-3">
                  <div className="text-[11px] uppercase tracking-wider text-zinc-500">Lock</div>
                  <div className="mt-1 text-sm font-semibold text-zinc-100">
                    {audit.share.password_required ? "Passphrase" : "Open"}
                  </div>
                </div>
              </div>

              <div>
                <div className="mb-2 flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-300">
                    <Activity className="h-3.5 w-3.5 text-emerald-400" />
                    Download Audit Trail ({audit.events.length})
                  </span>
                  <button
                    onClick={fetchAudit}
                    className="inline-flex items-center gap-1 text-xs text-zinc-400 hover:text-zinc-200"
                  >
                    <RefreshCw className="h-3 w-3" /> Refresh
                  </button>
                </div>

                {audit.events.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-zinc-800 py-5 text-center text-xs text-zinc-500">
                    No downloads recorded yet.
                  </div>
                ) : (
                  <div className="max-h-44 space-y-1.5 overflow-y-auto pr-1">
                    {audit.events.map((ev) => (
                      <div
                        key={ev.id}
                        className="rounded-lg border border-zinc-800/80 bg-zinc-950 px-3 py-2 text-xs"
                      >
                        <div className="flex items-center justify-between text-zinc-300">
                          <span>{new Date(ev.downloaded_at).toLocaleString()}</span>
                          <code className="text-[10px] text-zinc-500">
                            ip:{ev.ip_hash.slice(0, 10)}
                          </code>
                        </div>
                        <p className="mt-0.5 truncate text-[11px] text-zinc-500">
                          {ev.user_agent || "Unknown client"}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          ) : null}

          <div className="flex items-center justify-end gap-2 border-t border-zinc-800 pt-4">
            <button
              onClick={onClose}
              className="rounded-xl border border-zinc-700 px-4 py-2 text-xs font-medium text-zinc-300 hover:bg-zinc-800"
            >
              Close
            </button>
            <button
              onClick={handleBurn}
              disabled={burning}
              className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-500 disabled:opacity-50"
            >
              <Flame className="h-4 w-4" />
              {burning ? "Burning..." : "Burn File Permanently"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}