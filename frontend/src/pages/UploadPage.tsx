import { useRef, useState, type DragEvent } from "react";
import { Link } from "react-router-dom";
import {
  UploadCloud,
  Lock,
  Flame,
  Copy,
  Check,
  FileText,
  ExternalLink,
  Sparkles,
  Clock,
  SlidersHorizontal,
  ShieldCheck,
} from "lucide-react";
import {
  completeUpload,
  extractErrorMessage,
  formatBytes,
  initiateUpload,
  revokeShare,
  uploadDirectToStorage,
  type ExpiryOption,
} from "../api/client";
import {
  loadSavedVaults,
  removeVaultRecord,
  saveVaultRecord,
  type SavedVault,
} from "../utils/vaultStore";
import { ManageModal } from "../components/ManageModal";

export function UploadPage() {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [file, setFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [expiresIn, setExpiresIn] = useState<ExpiryOption>("24h");
  const [maxDownloads, setMaxDownloads] = useState<string>("1");
  const [password, setPassword] = useState("");

  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [stageLabel, setStageLabel] = useState("");
  const [error, setError] = useState<string | null>(null);

  const [createdVault, setCreatedVault] = useState<SavedVault | null>(null);
  const [copied, setCopied] = useState(false);
  const [recentVaults, setRecentVaults] = useState<SavedVault[]>(() => loadSavedVaults());
  const [activeManageVault, setActiveManageVault] = useState<SavedVault | null>(null);

  const handleSelectFile = (selected: File | null) => {
    setError(null);
    setCreatedVault(null);
    setFile(selected);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    const dropped = e.dataTransfer.files?.[0];
    if (dropped) handleSelectFile(dropped);
  };

  const loadSampleFile = () => {
    const sampleText = [
      "DropVault Direct-to-Cloud Verification Brief",
      "--------------------------------------------",
      `Generated at: ${new Date().toISOString()}`,
      "Transfer path: Browser -> Pre-Signed SigV4 PUT -> Object Storage",
      "Backend server RAM used for binary transfer: 0 bytes",
    ].join("\n");
    const sample = new File([sampleText], "dropvault-sample-brief.txt", {
      type: "text/plain",
    });
    handleSelectFile(sample);
  };

  const handleUpload = async () => {
    if (!file) return;
    setUploading(true);
    setProgress(0);
    setError(null);

    try {
      const contentType = file.type || "application/octet-stream";

      setStageLabel("1/3 Requesting SigV4 pre-signed upload URL...");
      const init = await initiateUpload({
        filename: file.name,
        size_bytes: file.size,
        mime_type: contentType,
        expires_in: expiresIn,
        max_downloads: maxDownloads === "unlimited" ? null : Number(maxDownloads),
        password: password.trim() || undefined,
      });

      setStageLabel("2/3 Streaming directly to cloud storage...");
      await uploadDirectToStorage(init.upload_url, file, contentType, (pct) => {
        setProgress(pct);
      });

      setStageLabel("3/3 Verifying object via HEAD check...");
      const meta = await completeUpload(init.asset_id);

      const vaultRecord: SavedVault = {
        token: meta.token,
        manageToken: init.manage_token,
        filename: meta.filename,
        sizeBytes: meta.size_bytes,
        expiresAt: meta.expires_at,
        createdAt: new Date().toISOString(),
      };

      setCreatedVault(vaultRecord);
      setRecentVaults(saveVaultRecord(vaultRecord));
      setFile(null);
      setPassword("");
    } catch (err) {
      setError(extractErrorMessage(err, "Upload failed. Check backend and object storage CORS."));
    } finally {
      setUploading(false);
      setStageLabel("");
    }
  };

  const shareUrl = createdVault ? `${window.location.origin}/s/${createdVault.token}` : "";

  const handleCopyLink = async () => {
    if (!shareUrl) return;
    await navigator.clipboard.writeText(shareUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleQuickBurn = async (vault: SavedVault) => {
    try {
      await revokeShare(vault.token, vault.manageToken);
      setRecentVaults(removeVaultRecord(vault.token));
      if (createdVault?.token === vault.token) {
        setCreatedVault(null);
      }
    } catch (err) {
      setError(extractErrorMessage(err, "Could not burn file."));
    }
  };

  return (
    <div className="mx-auto max-w-2xl px-4 py-10">
      <div className="mb-8 text-center">
        <div className="mb-3 inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-300">
          <ShieldCheck className="h-3.5 w-3.5" />
          Direct-to-Cloud • Zero Server File Buffering
        </div>
        <h1 className="text-3xl font-bold tracking-tight text-white sm:text-4xl">
          Share files that self-destruct
        </h1>
        <p className="mt-2 text-sm text-zinc-400">
          Files stream directly from your browser to S3-compatible storage via 60-second SigV4
          pre-signed URLs with atomic download caps.
        </p>
      </div>

      {createdVault ? (
        <div className="rounded-2xl border border-emerald-500/30 bg-zinc-900/90 p-6 shadow-xl">
          <div className="flex items-start justify-between gap-3">
            <div>
              <span className="text-xs font-semibold uppercase tracking-wider text-emerald-400">
                Vault Ready
              </span>
              <h2 className="mt-1 text-lg font-semibold text-white">{createdVault.filename}</h2>
              <p className="text-xs text-zinc-400">
                {formatBytes(createdVault.sizeBytes)} • Expires{" "}
                {new Date(createdVault.expiresAt).toLocaleString()}
              </p>
            </div>
            <button
              onClick={() => handleQuickBurn(createdVault)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-1.5 text-xs font-medium text-rose-300 hover:bg-rose-500/20"
            >
              <Flame className="h-3.5 w-3.5" /> Burn Now
            </button>
          </div>

          <div className="mt-5 flex items-center gap-2 rounded-xl border border-zinc-800 bg-zinc-950 p-3">
            <code className="flex-1 truncate text-sm text-emerald-400">{shareUrl}</code>
            <button
              onClick={handleCopyLink}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
            >
              {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
              {copied ? "Copied!" : "Copy Link"}
            </button>
          </div>

          <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Link
                to={`/s/${createdVault.token}`}
                className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-800 px-4 py-2 text-xs font-medium text-zinc-100 hover:bg-zinc-700"
              >
                <ExternalLink className="h-3.5 w-3.5" /> Test Download Page
              </Link>
              <button
                onClick={() => setActiveManageVault(createdVault)}
                className="rounded-xl border border-zinc-800 px-4 py-2 text-xs font-medium text-zinc-300 hover:bg-zinc-800"
              >
                View Audit Log
              </button>
            </div>
            <button
              onClick={() => setCreatedVault(null)}
              className="text-xs font-medium text-zinc-400 underline-offset-4 hover:text-white hover:underline"
            >
              Upload another file
            </button>
          </div>
        </div>
      ) : (
        <div className="rounded-2xl border border-zinc-800 bg-zinc-900/80 p-6 shadow-xl">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
            className={`cursor-pointer rounded-xl border-2 border-dashed p-8 text-center transition ${
              dragging
                ? "border-emerald-400 bg-emerald-500/10"
                : "border-zinc-700 bg-zinc-950/60 hover:border-zinc-500"
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              className="hidden"
              onChange={(e) => handleSelectFile(e.target.files?.[0] || null)}
            />

            {file ? (
              <div className="flex flex-col items-center">
                <FileText className="h-10 w-10 text-emerald-400" />
                <p className="mt-3 max-w-full truncate text-sm font-semibold text-white">
                  {file.name}
                </p>
                <p className="mt-1 text-xs text-zinc-400">
                  {formatBytes(file.size)} • {file.type || "application/octet-stream"}
                </p>
                <span className="mt-2 text-xs text-emerald-400">Click to replace file</span>
              </div>
            ) : (
              <div className="flex flex-col items-center">
                <UploadCloud className="h-10 w-10 text-zinc-400" />
                <p className="mt-3 text-sm font-medium text-zinc-200">
                  Drag & drop a file here, or click to browse
                </p>
                <p className="mt-1 text-xs text-zinc-500">Up to 100 MB • Executables blocked</p>
              </div>
            )}
          </div>

          {!file && (
            <div className="mt-3 flex justify-end">
              <button
                type="button"
                onClick={loadSampleFile}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-800/80 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-700"
              >
                <Sparkles className="h-3.5 w-3.5 text-amber-400" />
                Load 1-Click Sample File
              </button>
            </div>
          )}

          <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-zinc-400">
                <Clock className="h-3.5 w-3.5" /> Expires In
              </label>
              <select
                value={expiresIn}
                onChange={(e) => setExpiresIn(e.target.value as ExpiryOption)}
                className="w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 focus:border-emerald-500 focus:outline-none"
              >
                <option value="1h">1 Hour</option>
                <option value="24h">24 Hours</option>
                <option value="7d">7 Days</option>
              </select>
            </div>

            <div>
              <label className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-zinc-400">
                <SlidersHorizontal className="h-3.5 w-3.5" /> Max Downloads
              </label>
              <select
                value={maxDownloads}
                onChange={(e) => setMaxDownloads(e.target.value)}
                className="w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 focus:border-emerald-500 focus:outline-none"
              >
                <option value="1">1 (Burn after download)</option>
                <option value="3">3 Downloads</option>
                <option value="10">10 Downloads</option>
                <option value="unlimited">Unlimited</option>
              </select>
            </div>

            <div>
              <label className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-zinc-400">
                <Lock className="h-3.5 w-3.5" /> Passphrase (Optional)
              </label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Leave blank for open"
                className="w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-emerald-500 focus:outline-none"
              />
            </div>
          </div>

          {uploading && (
            <div className="mt-5 space-y-2">
              <div className="flex items-center justify-between text-xs text-zinc-300">
                <span>{stageLabel}</span>
                <span className="font-mono font-semibold text-emerald-400">{progress}%</span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-zinc-800">
                <div
                  className="h-full rounded-full bg-emerald-500 transition-all duration-150"
                  style={{ width: `${progress}%` }}
                />
              </div>
            </div>
          )}

          {error && (
            <div className="mt-4 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-300">
              {error}
            </div>
          )}

          <button
            type="button"
            disabled={!file || uploading}
            onClick={handleUpload}
            className="mt-6 w-full rounded-xl bg-emerald-600 px-4 py-3 text-sm font-semibold text-white transition hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {uploading ? "Uploading directly to cloud storage..." : "Create Expiring Share Link"}
          </button>
        </div>
      )}

      {recentVaults.length > 0 && (
        <div className="mt-8">
          <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-zinc-500">
            Recent Vaults (Saved Locally)
          </h3>
          <div className="space-y-2">
            {recentVaults.map((v) => (
              <div
                key={v.token}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-800/80 bg-zinc-900/50 px-4 py-3"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-zinc-200">{v.filename}</p>
                  <p className="text-xs text-zinc-500">
                    {formatBytes(v.sizeBytes)} • Token: <code className="text-zinc-400">{v.token}</code>
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Link
                    to={`/s/${v.token}`}
                    className="rounded-lg border border-zinc-700 px-2.5 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800"
                  >
                    Open
                  </Link>
                  <button
                    onClick={() => setActiveManageVault(v)}
                    className="rounded-lg bg-zinc-800 px-2.5 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-700"
                  >
                    Audit / Burn
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {activeManageVault && (
        <ManageModal
          vault={activeManageVault}
          onClose={() => setActiveManageVault(null)}
          onBurned={(burnedToken) => {
            setRecentVaults(removeVaultRecord(burnedToken));
            if (createdVault?.token === burnedToken) setCreatedVault(null);
          }}
        />
      )}
    </div>
  );
}