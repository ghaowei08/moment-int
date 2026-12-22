import { Alert, Button, Card, Stack, TextField, Typography } from "@mui/material";
import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../../context/AuthContext";

export function LoginPage() {
  const { login } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    setBusy(true);
    setError(null);
    try {
      await login(String(fields.get("username") ?? ""), String(fields.get("password") ?? ""));
    } catch (reason) {
      setError(reason instanceof TypeError ? "The server could not be reached." :
        reason instanceof Error ? reason.message : "Could not sign in.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card variant="outlined" sx={{ p: { xs: 3, sm: 4 }, boxShadow: "0 18px 52px #12313e12" }}>
      <Stack component="form" spacing={2.25} onSubmit={submit}>
        <Typography component="h1" variant="h4" fontWeight={750} letterSpacing="-0.04em">Admin login</Typography>
        {error && <Alert severity="error">{error}</Alert>}
        <TextField label="Username" name="username" autoComplete="username" required />
        <TextField label="Password" name="password" type="password" autoComplete="current-password" required />
        <Button type="submit" variant="contained" size="large" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</Button>
        <Button component={Link} to="/listings" sx={{ alignSelf: "flex-start", px: 0 }}>Back to plans</Button>
      </Stack>
    </Card>
  );
}
