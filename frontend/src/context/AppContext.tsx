import { CssBaseline, ThemeProvider, createTheme } from "@mui/material";
import type { ReactNode } from "react";
import { ListingProvider } from "./ListingContext";
import { ListingDetailProvider } from "./ListingDetailContext";
import { AuthProvider } from "./AuthContext";
import { ReportProvider } from "./ReportContext";

const theme = createTheme({
  palette: {
    primary: { main: "#075957" },
    background: { default: "#f6f8fa", paper: "#fff" },
    text: { primary: "#17252b", secondary: "#49616a" },
    divider: "#d9e4e7",
  },
  typography: {
    fontFamily: '"Segoe UI", system-ui, sans-serif',
    button: { textTransform: "none", fontWeight: 650 },
  },
  shape: { borderRadius: 12 },
});

export function AppContext({ children }: { children: ReactNode }) {
  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <AuthProvider>
        <ListingProvider>
          <ListingDetailProvider><ReportProvider>{children}</ReportProvider></ListingDetailProvider>
        </ListingProvider>
      </AuthProvider>
    </ThemeProvider>
  );
}
