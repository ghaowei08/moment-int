# Travel eSIM commerce take-home

A TypeScript application for selling travel eSIMs on a website, Shopee MY, and Lazada MY. It groups a supplier catalogue into channel listings, buys one eSIM per paid unit, handles per-unit refunds, and reconciles order profit. The [original assignment](original/ASSIGNMENT.md), [supplier API reference](original/provider-api.md), and catalogue files are in [`original/`](original/).

## Stack and architecture

- **NestJS and TypeScript** provide module boundaries and dependency injection for the order, purchase, refund, pricing, and settlement flows. Channel managers translate their own payloads into shared order and refund shapes. Controllers expose the common APIs.
- **Prisma and SQLite** provide typed access, migrations, transactions, and unique constraints. SQLite lets a reviewer reproduce the demo with a local file. Order intake commits the order, items, and eSIM units together before the background worker submits purchases.
- **React, Vite, React Router, and Material UI** provide the public catalogue and admin report. Pages consume context hooks, and the API layer handles requests and JWT renewal.
- **Nest CLI and webpack** compile the backend from [`src/index.ts`](backend/src/index.ts) into one `backend/dist/index.js`. The runtime uses installed dependencies and the generated Prisma Client.

## Run locally

Use Node.js **22.12 or later in the 22.x line** and npm. The two directories have separate lockfiles. On Windows, use `npm.cmd` if PowerShell blocks the `npm` script shim.

From the repository root, copy `backend/.env.example` to `backend/.env`. In PowerShell use `Copy-Item backend/.env.example backend/.env`. The example points to the local database at `backend/prisma/dev.db` and supplies the demo bearer credentials. Use a fresh database file when reproducing the counts below.

```sh
cd backend
npm ci
node -e "require('node:fs').appendFileSync('prisma/dev.db', '')"
npm run db:migrate
npm run db:seed
npm run db:seed
npm start
```

`npm ci` generates Prisma Client. The Node command ensures the default SQLite file exists before migration and preserves any existing contents. This avoids a schema engine error observed when Prisma creates the file on Windows. The first seed writes **570 products, 56 listings, and 1,710 variations**. The second seed inserts **zero** products, listings, or variations and preserves the IDs. Use `WEBSITE_CHECKOUT_TOKEN` for trusted checkout and marketplace fixtures, the JWT returned by `/auth/login` for administrative API calls, and the order's buyer token for website order access. The optional `WEBBOOK_PROVIDER_SECRET` enables signed supplier callbacks.

In a second terminal at the repository root, start the UI.

```sh
cd frontend
npm ci
npm run dev
```

Open [the public catalogue](http://127.0.0.1:5173/listings). Select one or more plan cards, review the total, and check out with mock payment. Select **Admin login** and use the local demo account `admin` / `password` to open the [profit report](http://127.0.0.1:5173/admin/reports). For other ports, set `PORT` in the backend and `BACKEND_ORIGIN` in `frontend/.env.local`. See the [backend runbook](backend/README.md) and [frontend notes](frontend/README.md) for authentication, API payloads, and deployment behavior.

## Prisma data model

The [Prisma schema](backend/prisma/schema.prisma) contains these model groups.

| Models | Relationships and design |
| --- | --- |
| `Product`, `Listing`, `ListingDetail` | A supplier product is keyed by `productCode`. A listing belongs to one channel. Each variation joins a listing to one product and stores its allowance, duration, and prices. Unique constraints enforce one copy of a provider SKU per channel and one variation per allowance and duration within a listing. |
| `PricingConfig`, `PricingChange`, `PricingMarketplacePrice` | Store default markup and FX, the history of per-SKU price revisions, and the price accepted by the local marketplace mock. A failed sync preserves the confirmed selling price. |
| `Order`, `OrderItem`, `EsimUnit` | Orders are unique by channel and external reference. An order item snapshots the SKU and paid amounts. Each unit has its own stable purchase key, supplier reference, purchase cost and FX snapshots, and LPA access state. A quantity of three therefore produces three independently refundable units. |
| `RefundCase`, `RefundUnit` | A channel refund reference is unique within the order. A refund unit links the request to one `EsimUnit` and stores the usage evidence, buyer refund in MYR, and supplier credit in USD. A confirmed zero credit is stored as `0`. Pending credit is `null`. |
| `SettlementSnapshot` | Stores one latest, versioned evidence snapshot per order, including source, confirmed amount, and covered buyer refunds. The profit and daily report use the same calculation. |
| `MockProviderPurchase`, `PurchaseProviderEvent` | Store idempotent mock supplier submissions and verified callbacks that can be reconciled when the matching purchase becomes available. |
| `AuthAdmin`, `AuthSession`, `AuthRefreshToken` | Store the admin account, revocable login sessions, and hashed rotating refresh credentials. |

## Listing grouping and price rules

Each destination and plan type starts as one group. Hong Kong and Macau share a destination. Every sellable variation is a real provider SKU with two option dimensions, **data allowance** and **usage days**. Unlimited daily plans are identified from the supplier's description. The Hong Kong and Macau 100 GB daily allowance remains a finite high-speed allowance.

| Channel | Grouping | Listings | Variations | Largest listing | Observed maximum ratio |
| --- | --- | ---: | ---: | ---: | ---: |
| Website | One listing per destination and plan type. | 10 | 570 | 120 | No limit |
| Shopee MY | Keep unlimited separate, try contiguous allowance groups, and split on consecutive available durations before exceeding 50 SKUs or a 7× price ratio. Pick the fewest listings, then the fewest allowance groups, with a deterministic tie break. | 35 | 570 | 48 | 6.8963× |
| Lazada MY | Keep the allowance options together and split along consecutive available durations to stay within 60 SKUs. | 11 | 570 | 60 | No limit |

The supplied data requires no dropped SKUs. Marketplace titles use the destination and plan type, such as `China Daily Pass`. Split listings add a day range, and Shopee also lists the included data allowances. Each listing offers the available data allowance and day combinations as variations. The base price is `USD cost × 1.5 × 4.00`, rounded to MYR cents. Each channel SKU supports a price override. For Shopee, the candidate override is checked against the minimum and maximum prices of the whole listing. The full report includes titles, options, prices, and provider SKU mappings. Generate it from `backend/`.

```sh
npm run --silent catalogue:report > catalogue-report.json
```

## Tests and demos

Run these from `backend/`. The HTTP tests create their own SQLite databases and apply the migrations.

```sh
npm run demo:website
npm run demo:marketplaces
npm test
npm run build
```

- The website demo applies the migrations, seeds twice, buys three eSIMs, and refunds one. The marketplace demo runs the same traffic through Shopee and Lazada notification and polling fixtures.
- The full suite covers grouping and seed repeatability, channel-specific price overrides, 7× enforcement, webhook and order replay, asynchronous purchase failure and retry, refunds before activation and after use, and late callbacks after refund. It also covers admin auth, order profit, and the daily report.
- The three profit test orders reconcile to **RM 64.30** for Website, **−RM 110.25** for Shopee, and **−RM 109.75** for Lazada. The report totals **−RM 155.70** for these orders and tests the Malaysia date boundary and pending counts.
- Run `npm run start:prod` from `backend/` to launch the webpack artifact. Run `npm run build` from `frontend/` to create the static UI build.

## Assumptions and follow-up work

Website checkout is a trusted paid-order fixture. Shopee and Lazada order lookups, refunds, price pushes, and settlements use local fixtures. To demonstrate marketplace delivery, include a distinct `buyerToken` in a trusted order fixture, then use that bearer token with `GET /orders/{shopee|lazada}/{externalOrderId}/delivery`. The inbox shows one entry per eSIM and exposes its LPA when issued and open. The supplier mock recovers missing callbacks by looking up the original purchase key after 30 seconds.

Website buyers can withdraw a pending refund through `POST /orders/website/refunds/{refundId}/withdraw`. The demo checkout integration can reject it through the corresponding `/reject` endpoint. Marketplace fixtures support Shopee `REJECTED` and `CANCELLED` and Lazada `REFUND_REJECTED` and `REFUND_CANCELLED`. Closing a pending case restores access and allows a new request ID. A paid refund permanently revokes delivery through this app. If a buyer saved or installed a code, the supplier handles deactivation. An admin records supplier credits separately.

Order profit uses confirmed net channel revenue minus the purchase cost at the saved per-unit FX, plus confirmed supplier credits at that same FX. Website uses paid amount less buyer refunds and any recorded fees, Shopee uses escrow, and Lazada sums its finance transactions. The net channel figure already reflects covered buyer refunds. The daily report groups by Malaysia payment date. Shopee supplies `pay_time` in Unix seconds. The Lazada fixture accepts `payment.paidAt` and Website accepts `paidAt` as timestamps with a time zone. Fixtures without a timestamp use the intake time until a trusted replay supplies the actual time.

With live credentials, the next steps would be to validate marketplace notification authentication and settlement fields, replace the in-memory polling feeds with durable jobs, and test actual supplier deactivation and reconciliation on a staging account. The submission demonstrates those flows with fixtures and a local database.
