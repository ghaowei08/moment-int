import { Button, Container, Stack, Typography } from "@mui/material";
import { Link } from "react-router-dom";

export function NotFoundPage() {
  return (
    <Container maxWidth="lg" sx={{ py: 6 }}>
      <Stack spacing={2} alignItems="flex-start">
        <Typography component="h1" variant="h4">Page not found</Typography>
        <Button component={Link} to="/listings" variant="outlined">Browse plans</Button>
      </Stack>
    </Container>
  );
}
