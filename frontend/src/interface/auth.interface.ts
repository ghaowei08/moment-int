export interface AuthSession {
  username: string;
}

export interface AuthTokens {
  token: string;
  expiresAt: string;
  refreshToken: string;
  refreshExpiresAt: string;
}

export interface AuthContextValue {
  session: AuthSession | null;
  checking: boolean;
  login: (username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
}
