# Travel eSIM frontend

React, TypeScript, Vite, React Router and Material UI. Run from `frontend/` after migrating and seeding the backend.

```sh
npm ci
npm run dev
```

Open `http://127.0.0.1:5173/listings`. Vite proxies `/api` to the backend at `http://127.0.0.1:3000` by default. Copy `.env.example` to `.env.local` to override the backend origin. When deploying the static build, serve the app fallback for frontend routes and forward `/api/*` to NestJS with `/api` stripped.

## Structure

- `router/AppRouter.tsx` mounts `AppContext` and groups public, auth and admin routes.
- `layout/` contains `PublicLayout`, `AuthLayout` and `AdminLayout`.
- `page/` composes layouts' content and reads domain hooks. `component/` contains reusable render components.
- `context/AppContext.tsx` composes providers. `ListingContext.tsx` owns page state, loading, errors and retries.
- `api/` owns HTTP requests. Pages use Context hooks for data access.

The product list is public. `?page=2` is shareable and works with browser history. Context sends the page to the API, which applies pagination and returns the total. Requests for pages the user leaves are canceled.

Catalog cards open `/listings/:listingId` under `PublicLayout`. `ListingDetailContext` reads the selected listing and exposes its available data and day combinations. The price appears after selecting a valid pair. The back link returns to the source catalog page.

Select **Admin login** from the public header. The sign-in page lives in `page/auth/LoginPage.tsx` under `AuthLayout`. The local demo credentials are username `admin` and password `password` unless `ADMIN_BOOTSTRAP_PASSWORD` was configured on the backend. An authenticated session opens `/admin/reports` under `AdminLayout`. The API layer sends the access JWT in `Authorization: Bearer` and replaces the stored token pair and expiration times in `localStorage` on refresh. The auth context schedules refresh before expiry. Server-side checkout and admin API tokens remain outside the browser. Browser scripts can read the stored credentials. [OWASP storage guidance](https://cheatsheetseries.owasp.org/cheatsheets/HTML5_Security_Cheat_Sheet.html#local-storage)
