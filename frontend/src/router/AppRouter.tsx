import { LinearProgress } from "@mui/material";
import { lazy, Suspense } from "react";
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { AppContext } from "../context/AppContext";
import { AdminLayout } from "../layout/AdminLayout";
import { AuthLayout } from "../layout/AuthLayout";
import { PublicLayout } from "../layout/PublicLayout";
import { ListingPage } from "../page/ListingPage";
import { NotFoundPage } from "../page/NotFoundPage";

const LoginPage = lazy(() => import("../page/auth/LoginPage").then(module => ({ default: module.LoginPage })));
const ReportsPage = lazy(() => import("../page/admin/ReportsPage").then(module => ({ default: module.ReportsPage })));

function CatalogRedirect() {
  const { search } = useLocation();
  return <Navigate to={{ pathname: "/listings", search }} replace />;
}

export function AppRouter() {
  return (
    <BrowserRouter>
      <AppContext>
        <Routes>
          <Route element={<PublicLayout />}>
            <Route index element={<Navigate to="/listings" replace />} />
            <Route path="listings" element={<ListingPage />} />
            <Route path="listings/:listingId" element={<CatalogRedirect />} />
            <Route path="*" element={<NotFoundPage />} />
          </Route>
          <Route path="auth" element={<AuthLayout />}>
            <Route index element={<Navigate to="login" replace />} />
            <Route path="login" element={
              <Suspense fallback={<LinearProgress aria-label="Loading login" />}><LoginPage /></Suspense>
            } />
          </Route>
          <Route path="admin" element={<AdminLayout />}>
            <Route index element={<Navigate to="reports" replace />} />
            <Route path="reports" element={
              <Suspense fallback={<LinearProgress aria-label="Loading reports" />}><ReportsPage /></Suspense>
            } />
            <Route path="*" element={<NotFoundPage />} />
          </Route>
        </Routes>
      </AppContext>
    </BrowserRouter>
  );
}
