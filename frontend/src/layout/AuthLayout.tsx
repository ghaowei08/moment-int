import { Box, Container, LinearProgress } from "@mui/material";
import { Navigate, Outlet } from "react-router-dom";
import { SiteBrand } from "../component/SiteBrand";
import { useAuth } from "../context/AuthContext";

export function AuthLayout() {
  const { session, checking } = useAuth();
  if (session) return <Navigate to="/admin/reports" replace />;
  return (
    <Box sx={{ minHeight: "100dvh", display: "flex", flexDirection: "column" }}>
      <Container component="header" maxWidth="lg" sx={{ py: 2.5 }}><SiteBrand /></Container>
      <Container component="main" maxWidth="xs" sx={{ my: "auto", py: 4 }}>
        {checking ? <LinearProgress aria-label="Checking admin session" /> : <Outlet />}
      </Container>
    </Box>
  );
}
