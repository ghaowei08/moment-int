# eSIM backend

Run the commands below from the `backend/` directory. See the [project overview](../README.md) for the data model and the [take-home assignment](../original/ASSIGNMENT.md) for requirements.

## NestJS project structure

The Nest CLI starts from `src/index.ts`. `npm start` runs `nest start`, and `npm run start:dev` starts watch mode. `npm run build` bundles the application into `dist/index.js` with webpack. Run it with `npm run start:prod` from `backend/`, using the installed dependencies and Prisma client.

- `ProductModule` parses provider products, `ListingModule` groups channel listings, and `ListingDetailModule` prices and builds individual variations.
- The Website, Shopee and Lazada modules live in `src/channels/` and own their order and pricing managers.
- `OrdersModule` owns order intake, lookup and polling fixture intake. `OrdersService` delegates channel-specific work to the order managers and signals `PurchaseService` after committing a new order.
- `RefundModule` owns refund intake, settlement and eSIM access changes. `RefundService` delegates request validation and normalization to the channel refund managers.
- `PurchaseModule` handles upstream eSIM purchases and provider order results. The mock adapter uses the same result handler as the signed webhook. The worker scans persisted purchase states to resume work after a restart.
- `PricingModule` owns per-variation overrides and their revision history. `PricingService` calls a pricing manager in the selected channel module. `ShopeePricingManager` owns the 7× validation rule.
- `SettlementModule` reconciles channel net revenue in MYR against recorded buyer refunds. The channel settlement managers validate the source evidence.
- `ProfitModule` reads confirmed channel revenue and the per-eSIM cost and supplier credit in one database transaction.
- `ReportModule` groups the existing order profit calculation by Malaysia payment date and sales channel.
- `DatabaseModule` supplies the Prisma service, and `AuthModule` supplies checkout authorization.
- Each module keeps its TypeScript interfaces in one `src/interface/<module>.interface.ts` file. Names begin with the module name. Product, Listing and ListingDetail are also the names of the corresponding Prisma models.
- Shared guards, decorators and polling code live in `libs/guard/`, `libs/decorator/` and `libs/polling/` at the backend root.
- The entry points for seeding, reporting and end-to-end testing are `prisma/seed.ts`, `scripts/catalogue-report.ts` and `test/orders.e2e.test.ts`.

## Catalogue grouping report

Run with Node.js 22 or later:

```sh
npm ci
npm run --silent catalogue:report
npm test
```

The report is JSON written to standard output. It describes listings and maps each variation to its provider product code. With the supplied catalogue and default pricing it produces 10 website listings, 35 Shopee MY listings, and 11 Lazada MY listings. Each channel covers all 570 products. Tests verify full coverage, marketplace limits, deterministic grouping, and the Hong Kong & Macau daily allowance.

Set `ESIM_MARKUP_MULTIPLIER` or `ESIM_USD_TO_MYR_RATE` to preview alternative pricing. The default values are 1.5 and 4.00.

`GET /listings?page=1&pageSize=6` is the public website catalog. It returns only published website listings that have a purchasable variation. Each row includes the confirmed starting price in MYR and the number of available variations. The response contains `items`, `page`, `pageSize`, `pageCount` and `total`. Page size is capped at 50. An out-of-range page resolves to the last available page.

`GET /listings/:listingId` is public and returns the data allowance labels and confirmed MYR price of each sellable variation. Missing, unpublished and marketplace listings return `404`. Each variation represents one available allowance and validity combination.

The website cards use `GET /listings/plans?country=CN&type=DAILY_PACK&allowance=1GB_PER_DAY&days=5`. Each filter is optional. The endpoint returns exact MYR prices for individual website variations, filter options, and pagination (`page`, `pageSize`).


## Listing detail price overrides

Use the checkout bearer token for `GET /listing-details/:id/price` and `PATCH /listing-details/:id/price`. Pass the internal `ListingDetail.id` for the channel SKU you want to edit. The amount is in MYR.

| PATCH body | Result |
| --- | --- |
| `{"overridePriceMyr":"12.50"}` | Set the price for this channel SKU |
| `{"overridePriceMyr":null}` | Clear the override and use the base price |

Website prices take effect at checkout immediately. Shopee checks the candidate price against all variations in the listing, including their overrides. It returns HTTP 409 with the candidate listing's minimum and maximum if the highest exceeds 7 times the lowest. Lazada skips the price ratio check.

Shopee and Lazada send the absolute price to the local mock. The response includes the desired price, confirmed price, revision and sync state. A failed sync preserves the last confirmed price. Resend the same PATCH to retry that revision before submitting another change to the same listing.

## Local database and website demo

Copy `backend/.env.example` to `backend/.env` if it is missing. From `backend/`, install, migrate and seed.

```sh
npm ci
node -e "require('node:fs').appendFileSync('prisma/dev.db', '')"
npm run db:migrate
npm run db:seed
npm run db:seed
npm run demo:website
```

The local SQLite file is fixed at `backend/prisma/dev.db` in the Prisma schema; no `DATABASE_URL` configuration is needed. The Node command creates an empty file if it is absent and preserves any existing contents. The first seed on an empty database writes 570 provider products, 56 listings and 1,710 variations. A second seed inserts zero records and keeps existing IDs and prices. External marketplace listings are stored as drafts. The website listing prices are available for checkout after seeding. A seed that encounters an existing SKU in a different listing stops for review.

`npm run demo:website` starts an HTTP server on a temporary port against a fresh temporary SQLite database. It applies the migrations, seeds twice, places a website order for three eSIMs, waits for mock issuance, and refunds one. It also replays the checkout, refund and mock provider result to verify idempotency.

To run the API against the local seeded database, configure `WEBSITE_CHECKOUT_TOKEN` in `.env` and run `npm start`. The server listens on `127.0.0.1:3000` by default. Use the checkout bearer token for submission and mock refund confirmation. The trusted checkout caller supplies a random buyer token of at least 24 characters. The buyer uses that token as a bearer credential to read the order and request a refund.

| Method | Route | Body |
| --- | --- | --- |
| POST | `/orders/website` | `checkoutId`, `buyerToken`, `paidAmountMyr`, and `items` with `sellerSku` and `quantity` |
| GET | `/orders/website/:orderId` | Read purchase states and permitted LPA codes |
| POST | `/orders/website/refunds` | Internal `orderId`, `requestId` and the selected `unitId` |
| POST | `/orders/website/refunds/:refundId/complete` | Send `{}` to confirm a full refund for the selected unit or `buyerPaidBackMyr` for a confirmed partial buyer refund |

A seeded example is `WEBSITE/A-0021-ES-AU-T-ab2-30D/60D-20GB` at MYR 78.60 per unit. Use quantity 3 and `paidAmountMyr: "235.80"`. The worker persists one stable purchase key per eSIM and processes the mock result after acceptance. A refund request holds the selected LPA. Mock completion records the buyer refund amount and revokes that LPA in the application. Payments and provider issuance use local mocks.

The browser storefront uses `POST /orders/website/checkout` with mock payment. The endpoint accepts the checkout ID, buyer token, total and selected SKUs, validates them against confirmed prices, and creates the order through the same intake service.

## Supplier purchase results

All three sales channels use the same purchase flow. `POST /purchases/provider-webhook` accepts signed provider callbacks when `WEBBOOK_PROVIDER_SECRET` is set. It uses the signature format in [provider-api.md §7.5](../original/provider-api.md#75-signature). Array elements use dot paths with zero-based indices, matching the dot paths for nested objects. Mock purchase delivery works without configuring the webhook secret.

The create response acknowledges receipt. The `eventType = 1` result matches one eSIM by its idempotency key and checks the order references when provided. `0000` stores the provider order number, ICCID and LPA. A failure such as `5044` stores the provider code and message on that eSIM and leaves it without an LPA. Buyer order reads expose the purchase state. The provider error details stay in the database.

A lost create response leaves the eSIM pending for a retry with the original idempotency key. The HTTP webhook returns `{"code":"0000","msg":"success"}` after saving the verified event to `prisma/provider-webhook-inbox.db`. The inbox uses a separate SQLite file with full synchronization, so the ACK can complete while the business database is write-locked. If the inbox write fails, the endpoint returns `503` for provider retry.

The worker applies purchase results by the original idempotency key and deletes inbox records after the business transaction commits. A process restart can replay an unfinished record. Late acknowledgements and duplicate results preserve the terminal state. Verified order results for unmatched units enter `PurchaseProviderEvent` in the business database for later matching. Keep the `prisma/` directory on persistent storage, including `dev.db`, `provider-webhook-inbox.db`, and their SQLite sidecars.

Signed profile events (`eventType = 4`) record installation, and signed order-status events (`eventType = 5`) record evidence of non-activation, activation or use for matching eSIMs. Replayed or out-of-order status events cannot erase evidence that a card was installed, activated or used.

Run `node backend/scripts/staging-recovery.mjs` from the repository root with a local Docker engine to exercise container recreation and backup recovery. The drill creates its own volumes, force-stops the app after an ACK while the business database is still locked, and takes a consistent pair of SQLite snapshots with both writers stopped. It checks recovery on the original volume and on a fresh volume restored from the snapshots, then removes the drill resources.

From `backend/`, run `RUN_SQLITE_LOCK_TESTS=1 npm test` to include the 9.5-second and 12.5-second business database write-lock cases. The suite also covers process termination on both sides of the business commit, duplicate callbacks, and recovery when a client loses the ACK. Supplier lookup and burst timings are exercised against local fixtures. Real supplier retry timing and cross-host recovery in shared staging are pending.

Set `ESIM_PROVIDER_BASE_URL`, `ESIM_PROVIDER_ACCOUNT_ID`, and `ESIM_PROVIDER_SECRET` to enable HTTP lookup for non-mock purchases awaiting a result. The worker looks up the known provider order number or our channel order number, validates the matching identifiers and delivery fields, and applies eligible results under the original purchase key. Missing, conflicting, or unavailable results stay pending for review. The demo purchase adapter still submits mock purchases.

Administrators can inspect a purchase at `GET /purchases/review/{idempotencyKey}`. It shows the provider review reason and timestamps, any pending inbox entry, and the current settlement revision and refund discrepancy. Update settlement evidence through the existing settlement endpoint. `GET /purchases/inbox/health` exposes the queue size, oldest pending age, retrying entries, and this process's webhook 503 counter. It returns 503 for a backlog at least 60 seconds old, active retries, or a webhook storage failure in the last 60 seconds.

## Record a supplier refund

Call `POST /auth/login` with `{"username":"admin","password":"password"}`. Send the returned access token as a bearer credential for protected admin endpoints. Use the refresh token as the bearer credential for `POST /auth/refresh` and `POST /auth/logout`. A successful refresh returns both replacement tokens. After the supplier confirms the credit, use `PATCH /refunds/:refundId/provider-credit` with the internal refund ID returned by the Website, Shopee or Lazada refund endpoint. Send `{"providerCreditUsd":"1.25"}` to record USD 1.25, or `{"providerCreditUsd":"0.00"}` when the supplier confirms zero. An unrecorded credit is stored as `null`.

`@RequirePermission` applies `PermissionGuard` and declares `refund:record-provider-credit` for this endpoint. A valid admin login JWT grants this permission. An invalid credential returns `401`. An authenticated caller without the required permission receives `403`.

The amount is the total supplier credit for the selected eSIM. Sending the same amount again keeps the same refund record. Sending a corrected amount replaces the previous value. The supplier credit can be recorded before or after buyer settlement. The admin response shows `providerCreditUsd` alongside `buyerPaidBackMyr`, which is `null` until the buyer refund is confirmed.

Each refund snapshots the selected eSIM's known installation or usage state and its evidence timestamp at request time. Missing evidence is recorded as `UNKNOWN`. Provider credit is entered manually from the supplier confirmation for both unused and used eSIMs. Website completion supports a partial buyer refund up to the amount paid for the selected unit. The marketplace flows use the buyer amount reported by their settlement fixtures.

Refund requests hold the selected QR. Rejecting or withdrawing a pending case restores access to an issued eSIM and allows a new refund request ID. Buyer settlement revokes access and prevents a claimed but undispatched purchase from starting. An already dispatched purchase can still report its result after settlement. Its ICCID and LPA are recorded for reconciliation, and buyer reads continue to hide that QR. The HTTP tests cover refund release and late callbacks on all three channels and exercise the shared dispatch guard.


## Shopee MY and Lazada MY mock demo

Run `npm run demo:marketplaces`. It starts the NestJS API against an isolated SQLite database and exercises one three-eSIM order per marketplace. It verifies pending and paid refund notifications, duplicate order notices, duplicate and out-of-order refund notices, and a replay of each supplier issuance result. The resulting counts are three purchases and one refund per marketplace.

The order entry point is `POST /orders/:channel` for `website`, `shopee` and `lazada`. The controller calls `OrdersService`, which delegates validation and normalization to the channel's order manager. The service receives the standard result, checks for an existing order and creates the order lines and eSIM units in one transaction.

The marketplace examples use the same bearer token as trusted website checkout. Send mock notifications to `POST /orders/:channel`, send refund fixtures to `POST /orders/:channel/refunds`, and inspect an order with `GET /orders/:channel/:orderId` using its internal order ID.

Each marketplace module owns its polling loop. `POST /orders/:channel/polling` queues one mock order lookup result. Shopee expects `orderDetail`. Lazada expects `order` with `order_id` and `order_status`, plus `orderItems` and `payment`. The local in-memory feeds simulate the platform APIs. The poller calls the same `OrdersService` entry point as notifications, so both paths share the idempotency key.

- **Shopee order** uses `notification.data.order_sn` and a fixture response in `orderDetail.response.order_list`. The mock maps `item_id + model_id` and `model_sku`. A single line can contain multiple units. The return fixture uses `returnDetail.response`, `return_sn` and the matching item and model IDs. When a refund of one unit could match several eSIMs, the mock accepts an explicit `selectedUnitId` after review. A separate fixture flag `refundPaid` confirms that the buyer was actually refunded.
- **Lazada order** uses the trade order notice plus an `orderItems` fixture response and local `payment` evidence. The mock maps each `order_item_id` separately so repeated seller SKUs can still be refunded precisely. The reverse order notice identifies the line using `trade_order_line_id` and `reverse_order_line_id`. A mock `settlement` supplies the actual buyer amount on the demonstrated refund-success event.
- The fixture envelopes stand in for an API detail lookup and payment evidence. Real marketplace authentication, live API calls, and availability of these event types for a specific marketplace shop remain outside the mock.

References for the fixture fields are the [Shopee order detail reference mirror](https://github.com/Naputt1/shopee-v2-go/blob/main/order.type.gen.go), [Shopee return detail reference mirror](https://github.com/Naputt1/shopee-v2-go/blob/main/returns.type.gen.go), [Lazada order items](https://open.lazada.com/apps/doc/api?path=%2Forders%2Fitems%2Fget), and [Lazada reverse-order notifications](https://open.lazada.com/apps/doc/doc?docId=120232&nodeId=29537).

## Order settlement

Use `GET /settlements/:orderId` to read the settlement and `PUT /settlements/:orderId` to submit evidence. Use the internal order ID and an admin login JWT, which grants `settlement:manage`. Submit MYR only. Each PUT is a full snapshot with an increasing `revision`. Replaying the same revision and evidence returns the current view. A stale revision or changed evidence under the same revision returns `409`.

| Channel | Evidence and net revenue |
| --- | --- |
| Website | The saved checkout payment minus confirmed buyer refunds and any recorded fee. Use `receiptReference` and `feeMyr` to record the total documented fee. The take-home assumes zero fees until evidence is recorded. |
| Shopee MY | Use `escrowDetail.order_income.escrow_amount` from the accounting fixture and match `escrowDetail.order_sn` to the order. `confirmed` is the fixture's settlement flag. [Escrow detail endpoint](https://open.shopee.com/documents/v2/v2.payment.get_escrow_detail?module=97&type=1) |
| Lazada MY | Sum the signed `transactions` belonging to the order. A transaction ID appears once per statement. Fixture kinds are `SALE`, `FEE`, `REFUND` and `ADJUSTMENT`. `confirmed` marks a complete statement. [Lazada finance transaction types](https://developer.alibaba.com/docs/doc.htm?articleId=120956&docType=1&treeId=499) |

Marketplace fixtures include `includedRefunds` entries with the local marketplace refund reference and the buyer amount already reflected in the statement. Shopee uses the return serial. Lazada uses `reverse_order_id:reverse_order_line_id` and links each covered refund to its finance transaction rows. The buyer refund amount can differ from the seller debit. For example, a MYR 9.25 refund to the buyer with a MYR 8.75 seller debit reduces Lazada net revenue by MYR 8.75. The fixture wrapper carries confirmation and refund attribution evidence for the demo.

`channelNetMyr` shows the latest source amount. `netRevenueMyr` stays `null` for marketplace orders with missing or unconfirmed evidence or unmatched buyer refunds. Fully reconciled platform revenue uses the net figure as supplied, so refunds already in it are counted once. Supplier credits are handled separately from channel settlement.

## Profit per order

Use `GET /profits/:orderId` with an admin login JWT and the internal order ID. The response includes the revenue source, confirmed MYR net revenue, purchase costs, supplier credits, and each eSIM's original USD-to-MYR rate.

`profitMyr = netRevenueMyr - purchaseCostMyr + providerCreditMyr`. Channel net revenue already accounts for the buyer refund. For each issued eSIM, convert the stored purchase cost and confirmed supplier credit independently with that unit's purchase FX. Round each conversion to MYR cents, half up, then sum the order. A refund can revoke QR access while the issued eSIM still contributes its purchase cost.

Profit is `PENDING` with a reason when channel revenue is unconfirmed, procurement is unresolved, or an amount lacks a required cost or rate snapshot. For this take-home, canceled and failed purchases have no supplier charge. Unrecorded supplier credits are shown as `null` per unit and counted separately, so the order result includes only confirmed credits. A supplier credit confirmed as zero needs no conversion rate.

The HTTP tests reconcile the following sample orders. Each purchased three eSIMs at USD 13.10 each, with a purchase FX of MYR 4 per USD and USD 6.55 credited on one eSIM.

| Channel | Confirmed net MYR | Cost MYR | Supplier credit MYR | Profit MYR |
| --- | ---: | ---: | ---: | ---: |
| Website | 195.30 | 157.20 | 26.20 | 64.30 |
| Shopee MY | 20.75 | 157.20 | 26.20 | -110.25 |
| Lazada MY | 21.25 | 157.20 | 26.20 | -109.75 |

## Admin sign-in and reports

At startup, `UserService` checks the `users` table. If it is empty, it creates username `admin` with password `password`. A nonempty table is preserved, even if it has no `admin` account. The migration preserves existing users and sessions. Passwords are stored as salted scrypt hashes. Production requires `JWT_SECRET` with at least 32 bytes.

`POST /auth/login` returns `token`, `expiresAt`, `refreshToken`, and `refreshExpiresAt`. Send the JWT access token as `Authorization: Bearer <token>` for `GET /auth/session` and protected APIs. `POST /auth/refresh` takes `Authorization: Bearer <refreshToken>` and replaces both tokens. `POST /auth/logout` takes the same refresh credential and revokes the login. The access token lifetime is fixed at one hour, capped by the remaining login session lifetime. The login expires after eight hours, and refresh-token reuse revokes that login. [Refresh token rotation](https://www.rfc-editor.org/rfc/rfc9700.html#section-4.14.2)

`GET /reports/profit?from=YYYY-MM-DD&to=YYYY-MM-DD` requires the report permission and defaults to the last 30 Malaysia calendar days. The dates are inclusive. The report sums available order profit by channel and MYT payment day, and counts orders with pending profit separately. Use the admin login JWT to authenticate report requests.
