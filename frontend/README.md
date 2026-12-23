# Travel eSIM frontend

React, TypeScript, Vite, React Router and Material UI. Run from `frontend/` after migrating and seeding the backend.

```sh
npm ci
npm run dev
```

Open `http://127.0.0.1:5173/listings`. Vite proxies `/api` to the backend at `http://127.0.0.1:3000` by default. Copy `.env.example` to `.env.local` to override the backend origin.

For a single server, run `npm run build` from `frontend/` and start the backend. NestJS serves `frontend/dist` at `http://127.0.0.1:3000/` and accepts UI API requests under `/api`. Keep `frontend/dist` alongside the backend directory when deploying both builds.

## Structure

- `router/AppRouter.tsx` mounts `AppContext` and groups public, auth and admin routes.
- `layout/` contains `PublicLayout`, `AuthLayout` and `AdminLayout`.
- `page/` composes layouts' content and reads domain hooks. `component/` contains reusable render components.
- `context/AppContext.tsx` composes providers. `ListingContext.tsx` owns page state, loading, errors and retries.
- `api/` owns HTTP requests. Pages use Context hooks for data access.

The product list is public. `?page=2` is shareable and works with browser history. Context sends the page to the API, which applies pagination and returns the total. Requests for pages the user leaves are canceled.

Catalog cards toggle a specific allowance and duration. Selections stay in place when you change filters or pages. Checkout reviews the selected plans and total on the catalog page. Mock payment creates an order against the current confirmed prices. The order dialog shows the purchased eSIMs as the existing fulfillment workflow issues them. The latest order is available in the same browser tab after a reload.

Select **Login** from the public header. The sign-in page lives in `page/auth/LoginPage.tsx` under `AuthLayout`. The backend seeds the local demo credentials `admin` / `password` when the users table is empty. An authenticated session opens `/admin/reports` under `AdminLayout`. The API layer sends the access JWT in `Authorization: Bearer` and replaces the stored token pair and expiration times in `localStorage` on refresh. The auth context schedules refresh before expiry. The trusted checkout credential stays on the server. Browser scripts can read the stored session tokens. [OWASP storage guidance](https://cheatsheetseries.owasp.org/cheatsheets/HTML5_Security_Cheat_Sheet.html#local-storage)
