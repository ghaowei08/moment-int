import type { AuthSession } from "../interface/auth.interface";
import { readAuthTokens, writeAuthTokens } from "./auth-storage";
import { authorizedFetch, bearerHeaders, readTokenResponse, serializeAuth } from "./authorized-fetch";

export async function readSession(signal: AbortSignal): Promise<AuthSession> {
  const response = await authorizedFetch("/api/auth/session", { signal });
  if (!response.ok) throw new Error("The session could not be checked.");
  const { session } = await response.json() as { session: AuthSession };
  return session;
}

export function signIn(username: string, password: string): Promise<void> {
  return serializeAuth(async () => {
    const response = await fetch("/api/auth/login", {
      method: "POST", credentials: "omit", cache: "no-store",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password }),
    });
    if (response.status === 401) throw new Error("The username or password is incorrect.");
    if (!response.ok) throw new Error("Could not sign in. Please try again.");
    writeAuthTokens(await readTokenResponse(response));
  });
}

export function signOut(): Promise<void> {
  return serializeAuth(async () => {
    const tokens = readAuthTokens();
    if (!tokens) return;
    const response = await fetch("/api/auth/logout", {
      method: "POST", credentials: "omit", headers: bearerHeaders(tokens.refreshToken),
    });
    if (!response.ok && response.status !== 401) throw new Error("Could not sign out. Please try again.");
    writeAuthTokens(null);
  });
}
