import { createContext, useContext, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { readSession, signIn, signOut } from "../api/auth.api";
import { parseAuthTokens, readAuthStorage, subscribeToAuthStorage } from "../api/auth-storage";
import { AuthRequiredError, refreshAccessToken, refreshDelay } from "../api/authorized-fetch";
import type { AuthContextValue, AuthSession } from "../interface/auth.interface";

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const storage = useSyncExternalStore(subscribeToAuthStorage, readAuthStorage, () => null);
  const tokens = useMemo(() => parseAuthTokens(storage), [storage]);
  const hasCredentials = tokens !== null;
  const [session, setSession] = useState<AuthSession | null>(null);
  const [checked, setChecked] = useState(false);
  const [verification, setVerification] = useState(0);

  useEffect(() => {
    if (!hasCredentials) {
      setSession(null);
      setChecked(false);
      return;
    }
    const controller = new AbortController();
    void readSession(controller.signal).then(
      current => { if (!controller.signal.aborted) setSession(current); },
      () => { if (!controller.signal.aborted) setSession(null); },
    ).finally(() => { if (!controller.signal.aborted) setChecked(true); });
    return () => controller.abort();
  }, [hasCredentials, verification]);

  useEffect(() => {
    if (!tokens) return;
    let active = true;
    const current = tokens;
    let timer = window.setTimeout(renew, refreshDelay(current));
    function renew() {
      void refreshAccessToken(current).catch(error => {
        if (active && !(error instanceof AuthRequiredError)) timer = window.setTimeout(renew, 5000);
      });
    }
    return () => { active = false; window.clearTimeout(timer); };
  }, [tokens]);

  return (
    <AuthContext.Provider value={{
      session: hasCredentials ? session : null,
      checking: hasCredentials && !checked,
      login: async (username, password) => {
        await signIn(username, password);
        setChecked(false);
        setVerification(previous => previous + 1);
      },
      logout: signOut,
    }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth requires AuthProvider");
  return context;
}
