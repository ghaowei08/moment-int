import type { AuthTokens } from "../interface/auth.interface";

const storageKey = "moment.admin.tokens";
const changedEvent = "moment-admin-tokens-changed";

export function readAuthStorage(): string | null {
  return localStorage.getItem(storageKey);
}

export function parseAuthTokens(value: string | null): AuthTokens | null {
  if (!value) return null;
  try {
    const data: Partial<AuthTokens> | null = JSON.parse(value);
    if (!data || typeof data.token !== "string" || !data.token ||
        typeof data.refreshToken !== "string" || !data.refreshToken ||
        typeof data.expiresAt !== "string" || !Number.isFinite(Date.parse(data.expiresAt)) ||
        typeof data.refreshExpiresAt !== "string" || !Number.isFinite(Date.parse(data.refreshExpiresAt))) return null;
    return { token: data.token, refreshToken: data.refreshToken, expiresAt: data.expiresAt, refreshExpiresAt: data.refreshExpiresAt };
  } catch {
    return null;
  }
}

export function readAuthTokens(): AuthTokens | null {
  return parseAuthTokens(readAuthStorage());
}

export function writeAuthTokens(tokens: AuthTokens | null) {
  if (tokens) localStorage.setItem(storageKey, JSON.stringify(tokens));
  else localStorage.removeItem(storageKey);
  window.dispatchEvent(new Event(changedEvent));
}

export function subscribeToAuthStorage(onChange: () => void) {
  const storageChanged = (event: StorageEvent) => {
    if (event.storageArea === localStorage && (event.key === storageKey || event.key === null)) onChange();
  };
  window.addEventListener("storage", storageChanged);
  window.addEventListener(changedEvent, onChange);
  return () => {
    window.removeEventListener("storage", storageChanged);
    window.removeEventListener(changedEvent, onChange);
  };
}
