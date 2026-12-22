interface SwaggerResponse {
  url: string;
  status: number;
  obj?: unknown;
}

// Swagger serializes this function into its browser initialization script.
// Keep it self-contained: it cannot reference server-side variables or imports.
export function authorizeSwaggerResponse(response: SwaggerResponse): SwaggerResponse {
  const browser = window as unknown as {
    location: { origin: string };
    ui?: {
      preauthorizeApiKey(name: string, value: string): void;
      authActions: { logout(names: string[]): void };
    };
  };
  const url = new URL(response.url, browser.location.origin);
  if (url.origin !== browser.location.origin || !browser.ui || response.status < 200 || response.status >= 300) {
    return response;
  }
  if (url.pathname === "/auth/logout") {
    browser.ui.authActions.logout(["admin-token", "refresh-token"]);
  } else if (url.pathname === "/auth/login" || url.pathname === "/auth/refresh") {
    const tokens = response.obj as { token?: unknown; refreshToken?: unknown } | undefined;
    if (typeof tokens?.token === "string" && typeof tokens.refreshToken === "string") {
      browser.ui.preauthorizeApiKey("admin-token", tokens.token);
      browser.ui.preauthorizeApiKey("refresh-token", tokens.refreshToken);
    }
  }
  return response;
}
