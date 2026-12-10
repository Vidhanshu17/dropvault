import axios from "axios";

const API_BASE = import.meta.env.VITE_API_BASE_URL || "http://localhost:8000/api/v1";

export const api = axios.create({
  baseURL: API_BASE,
  headers: { "Content-Type": "application/json" },
});

export type ExpiryOption = "1h" | "24h" | "7d";

export interface InitiatePayload {
  filename: string;
  size_bytes: number;
  mime_type: string;
  expires_in: ExpiryOption;
  max_downloads: number | null;
  password?: string;
}

export interface InitiateResponse {
  asset_id: string;
  upload_url: string;
  upload_headers: Record<string, string>;
  share_token: string;
  manage_token: string;
  expires_at: string;
}

export interface ShareMetadata {
  token: string;
  filename: string;
  size_bytes: number;
  mime_type: string;
  password_required: boolean;
  max_downloads: number | null;
  download_count: number;
  remaining_downloads: number | null;
  expires_at: string;
  is_revoked: boolean;
}

export interface DownloadEventItem {
  id: number;
  ip_hash: string;
  user_agent: string;
  downloaded_at: string;
}

export interface ShareAuditResponse {
  share: ShareMetadata;
  is_available: boolean;
  events: DownloadEventItem[];
}

export async function initiateUpload(payload: InitiatePayload): Promise<InitiateResponse> {
  const { data } = await api.post<InitiateResponse>("/uploads/initiate/", payload);
  return data;
}

export async function uploadDirectToStorage(
  uploadUrl: string,
  file: File,
  contentType: string,
  onProgress: (percent: number) => void
): Promise<void> {
  await axios.put(uploadUrl, file, {
    headers: { "Content-Type": contentType },
    onUploadProgress: (evt) => {
      if (evt.total) {
        onProgress(Math.min(100, Math.round((evt.loaded * 100) / evt.total)));
      }
    },
  });
}

export async function completeUpload(assetId: string): Promise<ShareMetadata> {
  const { data } = await api.post<ShareMetadata>(`/uploads/${assetId}/complete/`);
  return data;
}

export async function getShareMetadata(token: string): Promise<ShareMetadata> {
  const { data } = await api.get<ShareMetadata>(`/shares/${token}/`);
  return data;
}

export async function claimDownload(token: string, password?: string) {
  const { data } = await api.post<{
    download_url: string;
    remaining_downloads: number | null;
    expires_in_seconds: number;
  }>(`/shares/${token}/download/`, { password: password || "" });
  return data;
}

export async function getShareAudit(token: string, manageToken: string): Promise<ShareAuditResponse> {
  const { data } = await api.get<ShareAuditResponse>(`/shares/${token}/audit/`, {
    headers: { "X-Manage-Token": manageToken },
  });
  return data;
}

export async function revokeShare(token: string, manageToken: string): Promise<{ detail: string }> {
  const { data } = await api.delete<{ detail: string }>(`/shares/${token}/`, {
    headers: { "X-Manage-Token": manageToken },
  });
  return data;
}

export function formatBytes(bytes: number): string {
  if (bytes === 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  const idx = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  return `${(bytes / Math.pow(1024, idx)).toFixed(idx === 0 ? 0 : 1)} ${units[idx]}`;
}

export function extractErrorMessage(err: unknown, fallback = "Something went wrong."): string {
  if (axios.isAxiosError(err)) {
    const data = err.response?.data;
    if (typeof data?.detail === "string") return data.detail;
    if (data && typeof data === "object") {
      const firstVal = Object.values(data)[0];
      if (Array.isArray(firstVal) && typeof firstVal[0] === "string") return firstVal[0];
    }
    if (err.message) return err.message;
  }
  return fallback;
}