export interface SavedVault {
  token: string;
  manageToken: string;
  filename: string;
  sizeBytes: number;
  expiresAt: string;
  createdAt: string;
}

const STORAGE_KEY = "dropvault_recent_uploads";

export function loadSavedVaults(): SavedVault[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as SavedVault[]) : [];
  } catch {
    return [];
  }
}

export function saveVaultRecord(record: SavedVault): SavedVault[] {
  const existing = loadSavedVaults().filter((item) => item.token !== record.token);
  const next = [record, ...existing].slice(0, 10);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  return next;
}

export function removeVaultRecord(token: string): SavedVault[] {
  const next = loadSavedVaults().filter((item) => item.token !== token);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  return next;
}