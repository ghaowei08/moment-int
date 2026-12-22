export interface AuthPrincipal {
  username: string;
}

export interface AuthTokens {
  token: string;
  expiresAt: string;
  refreshToken: string;
  refreshExpiresAt: string;
}

export interface AuthAccessClaims {
  sub: string;
  sid: string;
  kind: "admin_access";
  exp: number;
}
