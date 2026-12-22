import { Box, Button, Container, Stack, Typography } from "@mui/material";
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
              {session ? "Admin reports" : "Admin login"}
            </Button>
          </Stack>
        </Container>
      </Box>
      <Box component="main" sx={{ flex: 1 }}><Outlet /></Box>
      <Box component="footer" sx={{ borderTop: 1, borderColor: "divider" }}>
        <Container maxWidth="lg" sx={{ py: 2.5 }}>
          <Stack direction="row" gap={2} justifyContent="space-between">
            <Typography variant="body2" fontWeight={650}>Travel eSIM</Typography>
            <Typography variant="body2" color="text.secondary">Prices in MYR</Typography>
          </Stack>
        </Container>
      </Box>
    </Box>
  );
}
