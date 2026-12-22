import type { AuthTokens } from "../interface/auth.interface";
import { parseAuthTokens, readAuthTokens, writeAuthTokens } from "./auth-storage";

const refreshBufferMs = 20_000;
const authLock = "moment-admin-auth";
let localQueue = Promise.resolve();

export class AuthRequiredError extends Error {
  constructor() {
    super("Sign in again to continue.");
  }
}

export async function serializeAuth<T>(action: () => Promise<T>): Promise<T> {
  if (navigator.locks) return await navigator.locks.request(authLock, action);
  const result = localQueue.then(action);
  localQueue = result.then(() => undefined, () => undefined);
  return result;
}

export function bearerHeaders(token: string, existing?: HeadersInit): Headers {
  const headers = new Headers(existing);
  headers.set("Authorization", `Bearer ${token}`);
  return headers;
}

export function refreshDelay(tokens: AuthTokens): number {
  const accessExpires = Date.parse(tokens.expiresAt);
  const sessionExpires = Date.parse(tokens.refreshExpiresAt);
  const renewAt = accessExpires < sessionExpires - 1000 ? accessExpires - refreshBufferMs : sessionExpires;
  return Math.max(0, Math.min(renewAt, sessionExpires) - Date.now());
}

export async function readTokenResponse(response: Response): Promise<AuthTokens> {
  const tokens = parseAuthTokens(await response.text());
  if (!tokens) throw new Error("The server did not return valid credentials.");
  return tokens;
}

export function refreshAccessToken(previous: AuthTokens): Promise<AuthTokens> {
  return serializeAuth(async () => {
    const current = readAuthTokens();
    if (!current) throw new AuthRequiredError();
    if (current.refreshToken !== previous.refreshToken) return current;
    if (Date.parse(current.refreshExpiresAt) - Date.now() < 1000) {
      writeAuthTokens(null);
      throw new AuthRequiredError();
    }

    const response = await fetch("/api/auth/refresh", {
      method: "POST", credentials: "omit", cache: "no-store", headers: bearerHeaders(current.refreshToken),
    });
    if (response.status === 401) {
      if (readAuthTokens()?.refreshToken === current.refreshToken) writeAuthTokens(null);
      throw new AuthRequiredError();
    }
    if (!response.ok) throw new Error("Could not refresh the access token. Please try again.");
    const next = await readTokenResponse(response);
    if (readAuthTokens()?.refreshToken !== current.refreshToken) throw new AuthRequiredError();
    writeAuthTokens(next);
    return next;
  });
}

export async function authorizedFetch(path: string, options: RequestInit = {}): Promise<Response> {
  let current = readAuthTokens();
  if (!current) throw new AuthRequiredError();
  if (refreshDelay(current) === 0) current = await refreshAccessToken(current);

  const send = (token: string) => fetch(path, {
    ...options, credentials: "omit", cache: "no-store", headers: bearerHeaders(token, options.headers),
  });
  const response = await send(current.token);
  if (response.status !== 401) return response;

  const refreshed = await refreshAccessToken(current);
  const retry = await send(refreshed.token);
  if (retry.status === 401 && readAuthTokens()?.refreshToken === refreshed.refreshToken) {
    writeAuthTokens(null);
  }
  return retry;
}
