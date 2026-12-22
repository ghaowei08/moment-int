import { Box, Button, Container, Stack } from "@mui/material";
import { Link, Outlet } from "react-router-dom";
import { SiteBrand } from "../component/SiteBrand";
import { useAuth } from "../context/AuthContext";

export function PublicLayout() {
  const { session } = useAuth();
  return (
    <Box sx={{ minHeight: "100dvh", display: "flex", flexDirection: "column" }}>
      <Box component="header" sx={{ bgcolor: "background.paper", borderBottom: 1, borderColor: "divider" }}>
        <Container maxWidth="lg" sx={{ py: 2.25 }}>
          <Stack direction="row" justifyContent="space-between" alignItems="center">
            <SiteBrand />
            <Button component={Link} to={session ? "/admin/reports" : "/auth/login"} variant="outlined" size="small">
              {session ? "Admin reports" : "Login"}
            </Button>
          </Stack>
        </Container>
      </Box>
      <Box component="main" sx={{ flex: 1 }}><Outlet /></Box>
    </Box>
  );
}
