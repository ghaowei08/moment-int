import { Alert, Box, Container, IconButton, LinearProgress, Stack, SvgIcon, Tooltip } from "@mui/material";
import { useState } from "react";
import { Navigate, Outlet, useNavigate } from "react-router-dom";
import { SiteBrand } from "../component/SiteBrand";
import { useAuth } from "../context/AuthContext";

export function AdminLayout() {
  const { session, checking, logout } = useAuth();
  const navigate = useNavigate();
  const [signingOut, setSigningOut] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (checking) return <LinearProgress aria-label="Checking admin session" />;
  if (!session) return <Navigate to="/auth/login" replace />;

  async function signOut() {
    setSigningOut(true);
    setError(null);
    try {
      await logout();
      navigate("/auth/login", { replace: true });
    } catch {
      setError("Could not sign out. Please try again.");
    } finally {
      setSigningOut(false);
    }
  }

  return (
    <Box sx={{ minHeight: "100dvh" }}>
      <Box component="header" sx={{ bgcolor: "background.paper", borderBottom: 1, borderColor: "divider" }}>
        <Container maxWidth="lg" sx={{ py: 1.75 }}>
          <Stack direction="row" gap={1.5} alignItems="center" justifyContent="space-between">
            <SiteBrand />
            <Tooltip title="Sign out">
              <span>
                <IconButton aria-label="Sign out" color="primary" onClick={signOut} disabled={signingOut}>
                  <SvgIcon>
                    <path d="M10 4H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h5m5-12 4 4-4 4m4-4H9" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                  </SvgIcon>
                </IconButton>
              </span>
            </Tooltip>
          </Stack>
        </Container>
      </Box>
      <Container component="main" maxWidth="lg" sx={{ py: { xs: 3, md: 4 } }}>
        {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
        <Outlet />
      </Container>
    </Box>
  );
}
