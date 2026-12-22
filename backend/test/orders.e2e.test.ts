import "reflect-metadata";
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { once } from "node:events";
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, rmdirSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, before, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { INestApplication } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { JwtService } from "@nestjs/jwt";
import { PrismaClient, type EsimUnit, type Order } from "@prisma/client";
import { AppModule } from "../src/app.module";
import { UserService } from "../src/user/user.service";
import { AuthService } from "../src/auth/auth.service";
import type { AuthAccessClaims, AuthTokens } from "../src/interface/auth.interface";
import { ProductService } from "../src/product/product.service";
import { PurchaseService } from "../src/purchase/purchase.service";
import type { OrdersBuyerOrder, OrdersMarketplaceRead } from "../src/interface/orders.interface";
import type { ListingPublicDetail, ListingPublicPage } from "../src/interface/listing.interface";
import type { ProfitView } from "../src/interface/profit.interface";
import type { PurchaseProviderOrder } from "../src/interface/purchase.interface";
import type { ReportProfitView } from "../src/interface/report.interface";
import type { SettlementView } from "../src/interface/settlement.interface";
import { seedCatalogue } from "../prisma/seed";
import type { ListingService } from "../src/listing/listing.service";

const demoProductCode = "A-0021-ES-AU-T-ab2-30D/60D-20GB";
const projectRoot = resolve(__dirname, "../..");
const tempDirectory = mkdtempSync(join(tmpdir(), "moment-esim-"));
const databasePath = join(tempDirectory, "website.db");
const databaseUrl = "file:" + databasePath.replaceAll("\\", "/");
const checkoutToken = randomUUID();
const adminToken = randomUUID();
const providerSecret = randomUUID();
const prisma = new PrismaClient({ datasourceUrl: databaseUrl });

let firstSeed: Awaited<ReturnType<typeof seedCatalogue>>;
let secondSeed: Awaited<ReturnType<typeof seedCatalogue>>;
let firstIds: Awaited<ReturnType<typeof catalogueIds>>;
let secondIds: Awaited<ReturnType<typeof catalogueIds>>;

function catalogueIds() {
  return Promise.all([
    prisma.product.findMany({ select: { productCode: true }, orderBy: { productCode: "asc" } }),
    prisma.listing.findMany({ select: { id: true }, orderBy: { id: "asc" } }),
    prisma.listingDetail.findMany({ select: { id: true, listingId: true }, orderBy: { id: "asc" } }),
  ]);
}

before(async () => {
  writeFileSync(databasePath, "", { flag: "wx" });
  process.env.NODE_ENV = "test";
  process.env.TEST_DATABASE_URL = databaseUrl;
  const schemaPath = join(tempDirectory, "schema.prisma");
  writeFileSync(schemaPath, readFileSync(join(projectRoot, "prisma/schema.prisma"), "utf8")
    .replace('"file:./dev.db"', JSON.stringify(databaseUrl)));
  cpSync(join(projectRoot, "prisma/migrations"), join(tempDirectory, "migrations"), { recursive: true });
  process.env.WEBSITE_CHECKOUT_TOKEN = checkoutToken;
  process.env.NODE_ENV = "test";
  process.env.WEBBOOK_PROVIDER_SECRET = providerSecret;
  execFileSync(process.execPath, [join(projectRoot, "node_modules/prisma/build/index.js"), "migrate", "deploy", "--schema", schemaPath], {
    cwd: projectRoot, env: process.env, stdio: "pipe",
  });
  const input = await new ProductService().load();
  firstSeed = await seedCatalogue(prisma, input);
  firstIds = await catalogueIds();
  await prisma.listing.updateMany({
    where: { channel: { in: ["SHOPEE_MY", "LAZADA_MY"] } },
    data: { title: "Legacy marketplace title" },
  });
  secondSeed = await seedCatalogue(prisma, input);
  secondIds = await catalogueIds();
});

after(async () => {
  await prisma.$disconnect();
  rmSync(join(tempDirectory, "migrations"), { recursive: true, force: true });
  for (const file of readdirSync(tempDirectory)) unlinkSync(join(tempDirectory, file));
  rmdirSync(tempDirectory);
});

test("migrates and seeds 570 products twice without changing existing IDs", async t => {
  assert.deepEqual(firstSeed.inserted, { providerProducts: 570, listings: 56, variants: 1710 });
  assert.deepEqual(secondSeed.inserted, { providerProducts: 0, listings: 0, variants: 0 });
  assert.deepEqual(firstIds, secondIds);
  assert.deepEqual(secondIds.map(rows => rows.length), [570, 56, 1710]);
  const listings = await prisma.listing.groupBy({ by: ["channel"], _count: true, orderBy: { channel: "asc" } });
  const variants = await prisma.listingDetail.groupBy({ by: ["channel"], _count: true, orderBy: { channel: "asc" } });
  assert.deepEqual(listings.map(row => [row.channel, row._count]), [["LAZADA_MY", 11], ["SHOPEE_MY", 35], ["WEBSITE", 10]]);
  assert.deepEqual(variants.map(row => [row.channel, row._count]), [["LAZADA_MY", 570], ["SHOPEE_MY", 570], ["WEBSITE", 570]]);
  assert.equal(await prisma.listing.count({ where: { title: "Legacy marketplace title" } }), 0);
  t.diagnostic("570 provider products, 56 listings, 1710 variants. Second seed inserted 0 and preserved all IDs.");
});

const adminTokens = new WeakMap<INestApplication, string>();

async function request<T>(
  app: INestApplication, path: string, token: string, status: number, body?: unknown,
  method = body === undefined ? "GET" : "POST",
): Promise<T> {
  if (token === adminToken) {
    let accessToken = adminTokens.get(app);
    if (!accessToken) {
      const login = await fetch((await app.getUrl()) + "/auth/login", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ username: "admin", password: "password" }),
      });
      assert.equal(login.status, 200);
      accessToken = ((await login.json()) as AuthTokens).token;
      adminTokens.set(app, accessToken);
    }
    token = accessToken;
  }
  const response = await fetch((await app.getUrl()) + path, {
    method,
    headers: {
      authorization: "Bearer " + token,
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(5_000),
  });
  const data: unknown = await response.json();
  assert.equal(response.status, status, JSON.stringify(data));
  return data as T;
}

async function assertReportedProfit(
  app: INestApplication, order: Pick<Order, "paidAt" | "channel">, profitMyr: string | null,
): Promise<void> {
  const day = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kuala_Lumpur", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(order.paidAt);
  const path = `/reports/profit?from=${day}&to=${day}`;
  const report = await request<ReportProfitView>(app, path, adminToken, 200);
  assert.deepEqual(report.rows.find(row => row.channel === order.channel), {
    day, channel: order.channel, orders: 1, refundedOrders: 1, pendingOrders: profitMyr === null ? 1 : 0, profitMyr,
  });
}

async function waitFor<T>(read: () => Promise<T>, ready: (state: T) => boolean): Promise<T> {
  const deadline = Date.now() + 10_000;
  do {
    const state = await read();
    if (ready(state)) return state;
    await sleep(70);
  } while (Date.now() < deadline);
  throw new Error("Timed out waiting for the mock provider");
}

function signedProviderResult(
  idempotencyKey: string, code: string, msg: string, orderInfo?: Record<string, string>,
) {
  const data = { eventType: 1, businessType: "ESIM", idempotencyKey, ...(orderInfo ? { orderInfo } : {}) };
  const keys = ["code" + code, "msg" + msg, "data.eventType1", "data.businessTypeESIM", "data.idempotencyKey" + idempotencyKey];
  for (const [key, value] of Object.entries(orderInfo ?? {})) keys.push("data.orderInfo." + key + value);
  const sign = createHash("md5").update(providerSecret + keys.sort().join("") + providerSecret).digest("hex");
  return { code, msg, data, sign };
}

function signedUsageEvent(eventType: 4 | 5, fields: Record<string, string>) {
  const data = { eventType, businessType: "ESIM", data: [fields] };
  const keys = ["code0000", "msgsuccess", "data.businessTypeESIM", "data.eventType" + eventType];
  for (const [key, value] of Object.entries(fields)) keys.push("data.data.0." + key + value);
  const sign = createHash("md5").update(providerSecret + keys.sort().join("") + providerSecret).digest("hex");
  return { code: "0000", msg: "success", data, sign };
}

function purchaseTestHooks(app: INestApplication) {
  return app.get(PurchaseService) as unknown as {
    submitProviderOrder: PurchaseService["submitProviderOrder"];
    lookupMockResult: PurchaseService["lookupMockResult"];
    appendInboxEvent: PurchaseService["appendInboxEvent"];
    readReadyInboxEvents: PurchaseService["readReadyInboxEvents"];
    hasPendingInboxResult: PurchaseService["hasPendingInboxResult"];
    readInboxStats: PurchaseService["readInboxStats"];
  };
}

async function sendAndProcessWebhook(app: INestApplication, body: unknown) {
  const ack = await request(app, "/purchases/provider-webhook", checkoutToken, 200, body);
  await waitFor(() => purchaseTestHooks(app).readReadyInboxEvents(), rows => rows.length === 0);
  return ack;
}

function reportUsage(app: INestApplication, unit: EsimUnit, orderStatus: string, observedAt: Date) {
  assert.ok(unit.providerOrderNo && unit.iccid);
  return sendAndProcessWebhook(app, signedUsageEvent(5, {
    orderNo: unit.providerOrderNo, channelOrderNo: unit.providerReference, iccid: unit.iccid,
    orderStatus, statusChangeTime: observedAt.toISOString(),
  }));
}

async function markUsed(app: INestApplication, unitId: string) {
  const unit = await prisma.esimUnit.findUniqueOrThrow({ where: { id: unitId } });
  const observedAt = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000);
  await reportUsage(app, unit, "INUSE", observedAt);
  await reportUsage(app, unit, "NOTACTIVE", new Date());
  return { unit, observedAt };
}

function shopeeOrderFixture(externalOrderId: string, sellerSku: string, paid: boolean) {
  return {
    notification: { data: { order_sn: externalOrderId } },
    orderDetail: { response: { order_list: [{
      order_sn: externalOrderId, currency: "MYR", total_amount: "35.50",
      order_status: paid ? "READY_TO_SHIP" : "UNPAID", pay_time: paid ? 1797829500 : 0,
      item_list: [{
        item_id: 701, model_id: 702, model_sku: sellerSku,
        model_quantity_purchased: 3, model_discounted_price: "12.00",
      }],
    }] } },
  };
}

function lazadaOrderFixture(externalOrderId: string, sellerSku: string, paid: boolean, notifiedLine = "904") {
  return {
    notification: { site: "lazada_my", message_type: 0, data: {
      trade_order_id: externalOrderId, trade_order_line_id: notifiedLine, order_status: paid ? "pending" : "unpaid",
    } },
    payment: { confirmed: paid, currency: "MYR", amountMyr: "35.50" },
    orderItems: { code: "0", data: ["904", "905", "906"].map(order_item_id => ({
      order_item_id, order_id: externalOrderId, currency: "MYR", sku: sellerSku, paid_price: "12.00",
    })) },
  };
}

function marketplaceRefundFixture(
  channel: "shopee" | "lazada", externalOrderId: string, externalLineId: string,
  requestId: string, paid: boolean, amount: string, selectedUnitId?: string,
) {
  return channel === "shopee" ? {
    notification: { data: { return_sn: requestId } },
    returnDetail: { response: {
      return_sn: requestId, order_sn: externalOrderId, currency: "MYR",
      status: paid ? "ACCEPTED" : "REQUESTED", refund_amount: amount,
      item: [{ item_id: 701, model_id: 702, amount: 1 }],
    } },
    refundPaid: paid,
    ...(selectedUnitId ? { selectedUnitId } : {}),
  } : {
    notification: { site: "lazada_my", message_type: 10, data: {
      trade_order_id: externalOrderId, trade_order_line_id: externalLineId,
      reverse_order_id: requestId, reverse_order_line_id: "911",
      reverse_status: paid ? "REFUND_SUCCESS" : "REFUND_INIT",
    } },
    ...(paid ? { settlement: { currency: "MYR", amountMyr: amount } } : {}),
  };
}

test("website buys three eSIMs once and refunds just the selected unit", async t => {
  const app = await NestFactory.create(AppModule, { logger: false, abortOnError: false });
  t.after(() => app.close());
  await app.listen(0, "127.0.0.1");

  const catalogOrigin = (await app.getUrl()) + "/listings";
  const plans = await fetch(`${catalogOrigin}/plans?country=CN&type=DAILY_PACK&allowance=1GB_PER_DAY&days=5`);
  assert.equal(plans.status, 200);
  const filtered = await plans.json() as Awaited<ReturnType<ListingService["listPlans"]>>;
  assert.equal(filtered.total, 1);
  assert.deepEqual(filtered.items.map(({ destination, productType, allowanceKey, days, priceMyr }) =>
    [destination, productType, allowanceKey, days, priceMyr]), [
    ["China", "DAILY_PACK", "1GB_PER_DAY", 5, "21.12"],
  ]);
  assert.ok(filtered.options.days.includes(5));
  const sortedPlans = await fetch(`${catalogOrigin}/plans?country=CN&days=3&pageSize=5&page=2`);
  assert.equal(sortedPlans.status, 200);
  const sortedPage = await sortedPlans.json() as Awaited<ReturnType<ListingService["listPlans"]>>;
  assert.deepEqual(sortedPage.items.map(plan => plan.allowanceLabel), ["3GB", "5GB", "10GB", "20GB", "30GB"]);
  const noPlans = await fetch(`${catalogOrigin}/plans?country=CN&days=999`);
  assert.equal(noPlans.status, 200);
  assert.equal((await noPlans.json() as { total: number }).total, 0);
  const invalidDays = await fetch(`${catalogOrigin}/plans?days=0`);
  assert.equal(invalidDays.status, 400);
  const browse = async (query: string) => {
    const response = await fetch(catalogOrigin + query, { signal: AbortSignal.timeout(5_000) });
    assert.equal(response.status, 200);
    return await response.json() as ListingPublicPage;
  };
  const [firstPage, secondPage] = await Promise.all([browse("?page=1&pageSize=6"), browse("?page=2&pageSize=6")]);
  assert.equal(firstPage.total, 10);
  assert.equal(firstPage.pageCount, 2);
  assert.deepEqual([firstPage.items.length, secondPage.items.length], [6, 4]);
  assert.equal(new Set([...firstPage.items, ...secondPage.items].map(listing => listing.id)).size, 10);
  assert.ok(firstPage.items.every(listing => Number(listing.fromPriceMyr) > 0 && listing.variationCount > 0));
  assert.deepEqual(await browse("?page=99"), secondPage);
  assert.equal((await fetch(catalogOrigin + "?page=0", { signal: AbortSignal.timeout(5_000) })).status, 400);

  const variant = await prisma.listingDetail.findFirstOrThrow({
    where: { channel: "WEBSITE", productCode: demoProductCode },
  });
  const price = variant.confirmedPriceMyr!;
  assert.equal(price.toFixed(2), "78.60");
  const detailUrl = catalogOrigin + "/" + variant.listingId;
  const browseDetail = async () => {
    const response = await fetch(detailUrl, { signal: AbortSignal.timeout(5_000) });
    assert.equal(response.status, 200);
    return await response.json() as ListingPublicDetail;
  };
  const detail = await browseDetail();
  assert.equal(detail.destination, "Thailand");
  assert.equal(detail.productType, "DATA_PACK");
  assert.ok(detail.allowanceOptions.some(option => option.key === "20GB_TOTAL" && option.label === "20GB"));
  assert.deepEqual(detail.variations.find(option => option.id === variant.id), {
    id: variant.id, allowanceKey: "20GB_TOTAL", days: 30, priceMyr: "78.60",
  });
  assert.equal(new Set(detail.variations.map(option => option.priceMyr)).size > 1, true);
  try {
    await prisma.listingDetail.update({ where: { id: variant.id }, data: { isActive: false } });
    assert.ok(!(await browseDetail()).variations.some(option => option.id === variant.id));
  } finally {
    await prisma.listingDetail.update({ where: { id: variant.id }, data: { isActive: true } });
  }
  const marketplaceListing = await prisma.listing.findFirstOrThrow({ where: { channel: "SHOPEE_MY" }, select: { id: true } });
  for (const id of ["missing-listing", marketplaceListing.id]) {
    assert.equal((await fetch(catalogOrigin + "/" + id, { signal: AbortSignal.timeout(5_000) })).status, 404);
  }
  const buyerToken = randomUUID();
  const checkout = {
    checkoutId: "demo-" + randomUUID(),
    buyerToken,
    paidAmountMyr: price.mul(3).toFixed(2),
    items: [{ sellerSku: variant.sellerSku, quantity: 3 }],
  };
  const createPath = "/orders/website";
  await request(app, createPath, randomUUID(), 401, checkout);
  const order = await request<{ id: string; replay: boolean }>(app, createPath, checkoutToken, 200, checkout);
  const websiteOrder = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
  assert.equal(order.replay, false);
  assert.deepEqual(await request(app, createPath, checkoutToken, 200, checkout), { id: order.id, replay: true });
  await request(app, createPath, checkoutToken, 409, { ...checkout, paidAmountMyr: price.mul(4).toFixed(2) });

  const settlementPath = "/settlements/" + order.id;
  const profitPath = "/profits/" + order.id;
  const readSettlement = () => request<SettlementView>(app, settlementPath, adminToken, 200);
  const readProfit = () => request<ProfitView>(app, profitPath, adminToken, 200);
  const fee = { revision: 1, currency: "MYR", feeMyr: "1.20", receiptReference: "website-fee-receipt" };
  await request(app, profitPath, buyerToken, 401);
  await request(app, profitPath, checkoutToken, 401);
  await request(app, "/profits/missing", adminToken, 404);
  await request(app, settlementPath, checkoutToken, 401, fee, "PUT");
  assert.equal((await readSettlement()).netRevenueMyr, checkout.paidAmountMyr);
  const websiteBeforeRefund = await request<SettlementView>(app, settlementPath, adminToken, 200, fee, "PUT");
  assert.equal(websiteBeforeRefund.source, "WEBSITE_PAYMENT");
  assert.equal(websiteBeforeRefund.status, "CONFIRMED");
  assert.equal(websiteBeforeRefund.netRevenueMyr, price.mul(3).sub("1.20").toFixed(2));

  const readPath = createPath + "/" + order.id;
  await request(app, readPath, randomUUID(), 404);
  const read = () => request<OrdersBuyerOrder>(app, readPath, buyerToken, 200);
  const issued = await waitFor(read, state => state.items[0].units.every(unit => unit.procurementState === "ISSUED"));
  assert.equal(issued.items[0].quantity, 3);
  const units = issued.items[0].units;
  assert.equal(units.length, 3);
  assert.equal(new Set(units.map(unit => unit.lpa)).size, 3);
  assert.ok(units.every(unit => unit.lpa?.startsWith("LPA:1$mock-esim.invalid$")));
  assert.equal(await prisma.order.count(), 1);
  assert.equal(await prisma.mockProviderPurchase.count(), 3);

  const selected = units[0];
  const { unit: usedUnit, observedAt } = await markUsed(app, selected.id);
  const refundPath = createPath + "/refunds";
  const refundBody = { orderId: order.id, requestId: "refund-" + randomUUID(), unitId: selected.id };
  const refund = await request<{ id: string; unitId: string; state: string }>(
    app, refundPath, buyerToken, 200, refundBody,
  );
  assert.equal(refund.state, "REQUESTED");
  assert.deepEqual(await readSettlement(), websiteBeforeRefund);
  const usageSnapshot = await prisma.refundUnit.findUniqueOrThrow({ where: { refundCaseId: refund.id } });
  assert.equal(usageSnapshot.usageStateAtRequest, "USAGE_RECORDED");
  assert.deepEqual(usageSnapshot.usageObservedAtRequest, observedAt);
  assert.deepEqual(await request(app, refundPath, buyerToken, 200, refundBody), refund);
  await request(app, refundPath, buyerToken, 409, { ...refundBody, unitId: units[1].id });
  const frozen = (await read()).items[0].units;
  assert.equal(frozen[0].qrAccessState, "HELD");
  assert.equal(frozen[0].lpa, undefined);
  assert.deepEqual(frozen.slice(1), units.slice(1));

  const creditPath = "/refunds/" + refund.id + "/provider-credit";
  const creditBody = { providerCreditUsd: 0 };
  const removedRoute = await request<{ error: string }>(app, "/admin" + creditPath, adminToken, 404, creditBody, "PATCH");
  assert.equal(removedRoute.error, "Not Found");
  await request(app, creditPath, buyerToken, 401, creditBody, "PATCH");
  await request(app, creditPath, checkoutToken, 401, creditBody, "PATCH");
  const adminWithoutPermission = t.mock.method(app.get(AuthService), "getPermissions", async () => []);
  await request(app, creditPath, adminToken, 403, creditBody, "PATCH");
  await request(app, profitPath, adminToken, 403);
  adminWithoutPermission.mock.restore();
  assert.equal((await prisma.refundUnit.findUniqueOrThrow({ where: { refundCaseId: refund.id } })).providerCreditUsd, null);
  assert.equal((await readProfit()).unconfirmedProviderCreditCount, 1);
  await request(app, "/refunds/missing/provider-credit", adminToken, 404, creditBody, "PATCH");
  for (const invalid of [-1, "1.001", null]) {
    await request(app, creditPath, adminToken, 400, { providerCreditUsd: invalid }, "PATCH");
  }
  assert.deepEqual(await request(app, creditPath, adminToken, 200, creditBody, "PATCH"), {
    ...refund, buyerPaidBackMyr: null, providerCreditUsd: "0.00",
  });
  assert.deepEqual((await read()).items[0].units, frozen);

  const completePath = createPath + "/refunds/" + refund.id + "/complete";
  await request(app, completePath, buyerToken, 401, {});
  await request(app, completePath, checkoutToken, 400, { buyerPaidBackMyr: price.add("0.01").toFixed(2) });
  const buyerPaidBackMyr = price.div(2).toFixed(2);
  const completion = { buyerPaidBackMyr };
  const paid = {
    id: refund.id, unitId: selected.id, state: "PAID", buyerPaidBackMyr,
    providerCreditUsd: "0.00",
  };
  assert.deepEqual(await request(app, completePath, checkoutToken, 200, completion), paid);
  assert.deepEqual(await request(app, completePath, checkoutToken, 200, completion), paid);
  const beforeCredit = await readProfit();
  assert.equal(beforeCredit.netRevenueMyr, "195.30");
  assert.equal(beforeCredit.profitMyr, "38.10");
  assert.equal(beforeCredit.unconfirmedProviderCreditCount, 0);
  await assertReportedProfit(app, websiteOrder, beforeCredit.profitMyr);
  const partialCredit = { providerCreditUsd: usedUnit.costUsdSnapshot!.div(2).toFixed(2) };
  assert.deepEqual(await request(app, creditPath, adminToken, 200, partialCredit, "PATCH"), {
    ...paid, ...partialCredit,
  });
  const websiteAfterRefund = await readSettlement();
  assert.equal(websiteAfterRefund.buyerRefundMyr, buyerPaidBackMyr);
  assert.equal(websiteAfterRefund.includedRefundMyr, buyerPaidBackMyr);
  assert.equal(websiteAfterRefund.netRevenueMyr, price.mul(3).sub("1.20").sub(buyerPaidBackMyr).toFixed(2));
  assert.deepEqual(await request(app, settlementPath, adminToken, 200, fee, "PUT"), websiteAfterRefund);
  assert.equal(await prisma.settlementSnapshot.count({ where: { orderId: order.id } }), 1);
  const websiteProfit = await readProfit();
  assert.equal(websiteProfit.status, "AVAILABLE");
  assert.equal(websiteProfit.revenueSource, "WEBSITE_PAYMENT");
  assert.equal(websiteProfit.purchaseCostMyr, "157.20");
  assert.equal(websiteProfit.providerCreditMyr, "26.20");
  assert.equal(websiteProfit.profitMyr, "64.30");
  await assertReportedProfit(app, websiteOrder, websiteProfit.profitMyr);
  assert.deepEqual(websiteProfit.units.find(unit => unit.unitId === selected.id), {
    unitId: selected.id, procurementState: "ISSUED", purchasedCostUsd: "13.10", fxUsdToMyr: "4",
    purchaseCostMyr: "52.40", providerCreditUsd: "6.55", providerCreditMyr: "26.20",
  });

  const pricingBefore = await prisma.pricingConfig.findUniqueOrThrow({ where: { id: "default" } });
  const productBefore = await prisma.product.findUniqueOrThrow({ where: { productCode: demoProductCode } });
  try {
    await prisma.pricingConfig.update({ where: { id: "default" }, data: { usdToMyrRate: "9.00" } });
    await prisma.product.update({ where: { productCode: demoProductCode }, data: { netCostUsd: "99.00" } });
    assert.deepEqual(await readProfit(), websiteProfit);
  } finally {
    await prisma.pricingConfig.update({ where: { id: "default" }, data: { usdToMyrRate: pricingBefore.usdToMyrRate } });
    await prisma.product.update({ where: { productCode: demoProductCode }, data: { netCostUsd: productBefore.netCostUsd } });
  }
  const stored = await prisma.esimUnit.findUniqueOrThrow({ where: { id: selected.id } });
  assert.ok(stored.issuedAt && stored.lpaPayload && stored.costUsdSnapshot && stored.fxUsdToMyr);
  await prisma.mockProviderPurchase.update({
    where: { idempotencyKey: stored.idempotencyKey }, data: { processedAt: null },
  });
  await waitFor(
    () => prisma.mockProviderPurchase.findUniqueOrThrow({ where: { idempotencyKey: stored.idempotencyKey } }),
    purchase => purchase.processedAt !== null,
  );

  const finalUnits = (await read()).items[0].units;
  assert.equal(finalUnits[0].procurementState, "ISSUED");
  assert.equal(finalUnits[0].qrAccessState, "REVOKED");
  assert.equal(finalUnits[0].lpa, undefined);
  assert.deepEqual(finalUnits.slice(1), units.slice(1));
  assert.equal(await prisma.mockProviderPurchase.count(), 3);
  assert.equal(await prisma.refundUnit.count(), 1);
  t.diagnostic("Website profit reconciled: MYR 195.30 net − 157.20 cost + 26.20 supplier credit = MYR 64.30 at the original FX.");
});


for (const [slug, channel] of [["shopee", "SHOPEE_MY"], ["lazada", "LAZADA_MY"]] as const) {
  test(slug + " marketplace polling and notification share intake, then refund one unit", async t => {
    const app = await NestFactory.create(AppModule, { logger: false, abortOnError: false });
    t.after(() => app.close());
    await app.listen(0, "127.0.0.1");

    const isShopee = slug === "shopee";
    const ordersBefore = await prisma.order.count();
    const purchasesBefore = await prisma.mockProviderPurchase.count();
    const refundsBefore = await prisma.refundUnit.count();
    const variant = await prisma.listingDetail.findFirstOrThrow({
      where: { channel, productCode: demoProductCode },
    });
    const externalOrderId = isShopee ? "251221SHOPEE3" : "9600000000000013";
    const targetLine = isShopee ? "701:702" : "905";
    const base = "/orders/" + slug;
    const shopeeOrder = (paid: boolean) => shopeeOrderFixture(externalOrderId, variant.sellerSku, paid);
    const lazadaOrder = (paid: boolean, notifiedLine = "904") => lazadaOrderFixture(externalOrderId, variant.sellerSku, paid, notifiedLine);
    const intakePath = base;
    await request(app, intakePath, randomUUID(), 401, isShopee ? shopeeOrder(true) : lazadaOrder(true));
    assert.deepEqual(await request(app, intakePath, checkoutToken, 200,
      isShopee ? shopeeOrder(false) : lazadaOrder(false)), { ignored: true });
    assert.equal(await prisma.order.count(), ordersBefore);

    const buyerToken = randomUUID();
    const orderNotice = { ...(isShopee ? shopeeOrder(true) : lazadaOrder(true)), buyerToken };
    const lazadaDetail = lazadaOrder(true);
    const pollingFixture = isShopee ? { orderDetail: shopeeOrder(true).orderDetail } : {
      order: { order_id: externalOrderId, order_status: "pending" },
      orderItems: lazadaDetail.orderItems,
      payment: lazadaDetail.payment,
    };
    assert.deepEqual(await request(app, base + "/polling", checkoutToken, 202, pollingFixture), { queued: true });
    const polled = await waitFor(() => prisma.order.findUnique({
      where: { channel_externalOrderId: { channel, externalOrderId } },
    }), order => order !== null);
    assert.ok(polled);
    const orderId = polled.id;

    const settlementPath = "/settlements/" + orderId;
    const readSettlement = () => request<SettlementView>(app, settlementPath, adminToken, 200);
    const readProfit = () => request<ProfitView>(app, "/profits/" + orderId, adminToken, 200);
    const recordSettlement = (evidence: unknown, status = 200) =>
      request<SettlementView>(app, settlementPath, adminToken, status, evidence, "PUT");
    const missing = await readSettlement();
    assert.equal(missing.source, isShopee ? "SHOPEE_ESCROW" : "LAZADA_FINANCE");
    assert.equal(missing.status, "PENDING");
    assert.equal(missing.pendingReason, "MISSING_EVIDENCE");
    assert.equal(missing.netRevenueMyr, null);
    assert.equal((await readProfit()).profitMyr, null);
    const refundRequestId = isShopee ? "marketplace-refund-01" : "marketplace-refund-01:911";
    const financeRows = [
      { transactionId: "sale", orderId: externalOrderId, kind: "SALE", amountMyr: "35.50" },
      { transactionId: "fee", orderId: externalOrderId, kind: "FEE", amountMyr: "-5.50" },
    ];
    const financeRefundRows = [
      { transactionId: "refund-a", orderId: externalOrderId, kind: "REFUND", amountMyr: "-4.00", refundRequestId },
      { transactionId: "refund-b", orderId: externalOrderId, kind: "REFUND", amountMyr: "-4.75", refundRequestId },
    ];
    const evidence = (revision: number, confirmed: boolean, withRefund = false) => isShopee ? {
      revision, currency: "MYR", confirmed,
      escrowDetail: { order_sn: externalOrderId, order_income: { escrow_amount: withRefund ? "20.75" : "30.00" } },
      includedRefunds: withRefund ? [{ requestId: refundRequestId, amountMyr: "9.25" }] : [],
    } : {
      revision, currency: "MYR", confirmed, statementReference: "LZ-statement-01",
      transactions: withRefund ? [...financeRows, ...financeRefundRows] : financeRows,
      includedRefunds: withRefund ? [{ requestId: refundRequestId, amountMyr: "9.25" }] : [],
    };
    const pending = await recordSettlement(evidence(1, false));
    assert.equal(pending.channelNetMyr, "30.00");
    assert.equal(pending.pendingReason, "SOURCE_PENDING");
    assert.equal(pending.netRevenueMyr, null);
    assert.equal((await recordSettlement(evidence(2, true))).netRevenueMyr, "30.00");

    const receipts = await Promise.all([
      request<{ id: string; replay: boolean }>(app, intakePath, checkoutToken, 200, orderNotice),
      request<{ id: string; replay: boolean }>(app, intakePath, checkoutToken, 200,
        isShopee ? orderNotice : lazadaOrder(true, "906")),
    ]);
    assert.deepEqual(receipts, [{ id: orderId, replay: true }, { id: orderId, replay: true }]);
    const readPath = base + "/" + orderId;
    await request(app, readPath, randomUUID(), 401);
    const read = () => request<OrdersMarketplaceRead>(app, readPath, checkoutToken, 200);
    const deliveryPath = base + "/" + externalOrderId + "/delivery";
    await request(app, deliveryPath, checkoutToken, 404);
    await request(app, deliveryPath, randomUUID(), 404);
    await request(app, intakePath, checkoutToken, 409, { ...orderNotice, buyerToken: randomUUID() });
    const readDelivery = () => request<OrdersMarketplaceRead>(app, deliveryPath, buyerToken, 200);
    const unitsFrom = (order: OrdersMarketplaceRead) => order.items.flatMap(item => item.units);
    const issued = await waitFor(read, order => {
      const units = unitsFrom(order);
      return units.length === 3 && units.every(unit => unit.procurementState === "ISSUED");
    });

    assert.equal(issued.channel, channel);
    assert.equal(issued.externalOrderId, externalOrderId);
    assert.equal(issued.paidAmountMyr, "35.50");
    assert.deepEqual(issued.items.map(item => item.quantity), isShopee ? [3] : [1, 1, 1]);
    const originalUnits = unitsFrom(issued);
    assert.ok(originalUnits.every(unit => unit.lpa?.startsWith("LPA:1$mock-esim.invalid$")));
    assert.equal(new Set(originalUnits.map(unit => unit.lpa)).size, 3);
    assert.deepEqual(await readDelivery(), issued);

    const line = issued.items.find(item => item.externalLineId === targetLine)!;
    const selected = line.units[isShopee ? 1 : 0];
    const { unit: usedUnit, observedAt } = await markUsed(app, selected.id);
    const makeRefundNotice = (paid: boolean, selectedUnitId?: string, amount = "9.25") =>
      marketplaceRefundFixture(slug, externalOrderId, targetLine, "marketplace-refund-01", paid, amount, selectedUnitId);
    const refundPath = base + "/refunds";
    if (isShopee) {
      await request(app, refundPath, checkoutToken, 409, makeRefundNotice(false));
      assert.equal(await prisma.refundUnit.count(), refundsBefore);
    }
    const initiated = makeRefundNotice(false, isShopee ? selected.id : undefined);
    const refund = await request<{ id: string; unitId: string; state: string }>(
      app, refundPath, checkoutToken, 200, initiated,
    );
    assert.equal(refund.unitId, selected.id);
    assert.equal(refund.state, "REQUESTED");
    const usageSnapshot = await prisma.refundUnit.findUniqueOrThrow({ where: { refundCaseId: refund.id } });
    assert.equal(usageSnapshot.usageStateAtRequest, "USAGE_RECORDED");
    assert.deepEqual(usageSnapshot.usageObservedAtRequest, observedAt);
    assert.deepEqual(await request(app, refundPath, checkoutToken, 200, initiated), refund);
    const frozen = unitsFrom(await read());
    assert.equal(frozen.find(unit => unit.id === selected.id)?.qrAccessState, "HELD");
    assert.equal(frozen.find(unit => unit.id === selected.id)?.lpa, undefined);

    const paidNotice = makeRefundNotice(true, isShopee ? selected.id : undefined);
    const settled = {
      id: refund.id, unitId: selected.id, state: "PAID", buyerPaidBackMyr: "9.25", providerCreditUsd: null,
    };
    const paidReceipts = await Promise.all([
      request(app, refundPath, checkoutToken, 200, paidNotice),
      request(app, refundPath, checkoutToken, 200, paidNotice),
    ]);
    assert.deepEqual(paidReceipts, [settled, settled]);
    const outOfDate = await readSettlement();
    assert.equal(outOfDate.buyerRefundMyr, "9.25");
    assert.equal(outOfDate.channelNetMyr, "30.00");
    assert.equal(outOfDate.pendingReason, "REFUND_COVERAGE_MISMATCH");
    assert.equal(outOfDate.netRevenueMyr, null);
    const pendingProfit = await readProfit();
    assert.equal(pendingProfit.status, "PENDING");
    assert.deepEqual(pendingProfit.pendingReasons, ["CHANNEL_SETTLEMENT_PENDING"]);
    assert.equal(pendingProfit.settlementPendingReason, "REFUND_COVERAGE_MISMATCH");
    assert.equal(pendingProfit.profitMyr, null);
    await assertReportedProfit(app, polled, pendingProfit.profitMyr);
    const wrongReference = isShopee ? {
      ...evidence(3, true, true), includedRefunds: [{ requestId: "wrong-refund", amountMyr: "9.25" }],
    } : {
      ...evidence(3, true, true),
      transactions: [...financeRows, ...financeRefundRows.map(row => ({ ...row, refundRequestId: "wrong-refund" }))],
      includedRefunds: [{ requestId: "wrong-refund", amountMyr: "9.25" }],
    };
    assert.equal((await recordSettlement(wrongReference)).pendingReason, "REFUND_COVERAGE_MISMATCH");
    const currentEvidence = evidence(4, true, true);
    if (!isShopee) {
      await recordSettlement({ ...currentEvidence, transactions: [...financeRows, ...financeRefundRows, financeRows[0]] }, 400);
    }
    const finalSettlement = await recordSettlement(currentEvidence);
    assert.equal(finalSettlement.status, "CONFIRMED");
    assert.equal(finalSettlement.includedRefundMyr, "9.25");
    assert.deepEqual(finalSettlement.coveredRefunds, [{ requestId: refundRequestId, amountMyr: "9.25" }]);
    assert.equal(finalSettlement.netRevenueMyr, isShopee ? "20.75" : "21.25");
    const replayEvidence = isShopee ? currentEvidence : {
      ...currentEvidence, transactions: [...financeRefundRows, ...financeRows].reverse(),
    };
    assert.deepEqual(await recordSettlement(replayEvidence), finalSettlement);
    await recordSettlement(evidence(4, true), 409);
    await recordSettlement(evidence(2, true), 409);
    assert.deepEqual(await readSettlement(), finalSettlement);
    assert.equal(await prisma.settlementSnapshot.count({ where: { orderId } }), 1);
    assert.deepEqual(await request(app, refundPath, checkoutToken, 200, initiated), settled);
    const creditPath = "/refunds/" + refund.id + "/provider-credit";
    const providerCreditUsd = usedUnit.costUsdSnapshot!.div(2).toFixed(2);
    const credited = { ...settled, providerCreditUsd };
    const beforeCredit = await readProfit();
    assert.equal(beforeCredit.profitMyr, isShopee ? "-136.45" : "-135.95");
    assert.equal(beforeCredit.providerCreditMyr, "0.00");
    assert.equal(beforeCredit.unconfirmedProviderCreditCount, 1);
    await assertReportedProfit(app, polled, beforeCredit.profitMyr);
    await request(app, creditPath, checkoutToken, 401, { providerCreditUsd }, "PATCH");
    assert.deepEqual(await request(app, creditPath, adminToken, 200, { providerCreditUsd }, "PATCH"), credited);
    assert.deepEqual(await request(app, creditPath, adminToken, 200, { providerCreditUsd }, "PATCH"), credited);
    assert.deepEqual(await request(app, refundPath, checkoutToken, 200, paidNotice), credited);
    const profit = await readProfit();
    assert.equal(profit.status, "AVAILABLE");
    assert.equal(profit.revenueSource, isShopee ? "SHOPEE_ESCROW" : "LAZADA_FINANCE");
    assert.equal(profit.netRevenueMyr, isShopee ? "20.75" : "21.25");
    assert.equal(profit.purchaseCostMyr, "157.20");
    assert.equal(profit.providerCreditMyr, "26.20");
    assert.equal(profit.unconfirmedProviderCreditCount, 0);
    assert.equal(profit.profitMyr, isShopee ? "-110.25" : "-109.75");
    await assertReportedProfit(app, polled, profit.profitMyr);
    await request(app, refundPath, checkoutToken, 409, makeRefundNotice(true, undefined, "9.26"));
    assert.deepEqual(await request(app, intakePath, checkoutToken, 200, orderNotice), { id: orderId, replay: true });

    const recordIds = originalUnits.map(unit => unit.id);
    const unitsBeforeReplay = await prisma.esimUnit.findMany({ where: { id: { in: recordIds } }, orderBy: { id: "asc" } });
    const keys = unitsBeforeReplay.map(unit => unit.idempotencyKey);
    assert.equal(new Set(keys).size, 3);
    assert.equal(await prisma.mockProviderPurchase.count({ where: { idempotencyKey: { in: keys } } }), 3);
    await prisma.mockProviderPurchase.updateMany({ where: { idempotencyKey: { in: keys } }, data: { processedAt: null } });
    await waitFor(
      () => prisma.mockProviderPurchase.count({ where: { idempotencyKey: { in: keys }, processedAt: null } }),
      pending => pending === 0,
    );
    assert.deepEqual(await prisma.esimUnit.findMany({
      where: { id: { in: recordIds } }, orderBy: { id: "asc" },
    }), unitsBeforeReplay);

    const finalUnits = unitsFrom(await read());
    assert.deepEqual(unitsFrom(await readDelivery()), finalUnits);
    assert.equal(finalUnits.find(unit => unit.id === selected.id)?.qrAccessState, "REVOKED");
    assert.equal(finalUnits.find(unit => unit.id === selected.id)?.lpa, undefined);
    assert.deepEqual(finalUnits.filter(unit => unit.id !== selected.id), originalUnits.filter(unit => unit.id !== selected.id));
    assert.equal(await prisma.order.count(), ordersBefore + 1);
    assert.equal(await prisma.mockProviderPurchase.count(), purchasesBefore + 3);
    assert.equal(await prisma.refundUnit.count(), refundsBefore + 1);
    t.diagnostic(channel + " profit reconciled: MYR " + profit.netRevenueMyr +
      " net − 157.20 cost + 26.20 supplier credit = MYR " + profit.profitMyr + ".");
  });
}

test("rotating admin Bearer tokens protect and reconcile the daily report", async t => {
  const app = await NestFactory.create(AppModule, { logger: false, abortOnError: false });
  t.after(() => app.close());
  await app.listen(0, "127.0.0.1");
  const origin = await app.getUrl();
  const reportUrl = origin + "/reports/profit?from=2026-12-21&to=2026-12-21";
  const login = (password: string) => fetch(origin + "/auth/login", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: "admin", password }),
  });
  const bearer = (token: string) => ({ headers: { authorization: "Bearer " + token } });
  const refresh = (token: string) => fetch(origin + "/auth/refresh", { ...bearer(token), method: "POST" });

  assert.equal(await prisma.user.count(), 1);
  assert.equal((await fetch(reportUrl)).status, 401);
  assert.equal((await fetch(reportUrl, bearer(adminToken))).status, 401);
  assert.equal((await login("incorrect-password")).status, 401);
  const signedIn = await login("password");
  assert.equal(signedIn.status, 200);
  assert.equal(signedIn.headers.get("set-cookie"), null);
  const issued = await signedIn.json() as AuthTokens;
  assert.equal((await fetch(reportUrl, bearer(issued.token))).status, 200);
  assert.equal(issued.token.split(".").length, 3);
  const accessLifetimeMs = Date.parse(issued.expiresAt) - Date.now();
  assert.ok(accessLifetimeMs > 3_590_000 && accessLifetimeMs <= 3_600_000);
  assert.ok(Date.parse(issued.refreshExpiresAt) > Date.parse(issued.expiresAt));
  assert.equal((await fetch(reportUrl, bearer(issued.refreshToken))).status, 401);
  assert.equal((await refresh(issued.token)).status, 401);
  const jwt = app.get(JwtService);
  const { sub, sid, kind } = jwt.verify<AuthAccessClaims>(issued.token);
  const expired = jwt.sign({ sub, sid, kind, exp: Math.floor(Date.now() / 1000) - 1 });
  assert.equal((await fetch(reportUrl, bearer(expired))).status, 401);

  const renewed = await refresh(issued.refreshToken);
  assert.equal(renewed.status, 200);
  const tokens = await renewed.json() as AuthTokens;
  assert.notEqual(tokens.token, issued.token);
  assert.notEqual(tokens.refreshToken, issued.refreshToken);
  assert.ok(Date.parse(tokens.expiresAt) >= Date.parse(issued.expiresAt));
  assert.equal(tokens.refreshExpiresAt, issued.refreshExpiresAt);
  const auth = bearer(tokens.token);
  assert.deepEqual(await (await fetch(origin + "/auth/session", auth)).json(), { session: { username: "admin" } });
  const orders = await prisma.order.findMany();
  assert.equal(orders.length, 3);
  t.after(async () => {
    await prisma.$transaction(orders.map(order => prisma.order.update({ where: { id: order.id }, data: { paidAt: order.paidAt } })));
  });
  for (const [index, order] of orders.entries()) {
    // The report groups by Malaysian payment date, including midnight at 16:00 UTC the previous day.
    await prisma.order.update({ where: { id: order.id }, data: { paidAt: new Date(Date.UTC(2026, 11, 20, 16 + index)) } });
  }
  const grouped = await fetch(reportUrl, auth);
  assert.equal(grouped.status, 200);
  const report = await grouped.json() as ReportProfitView;
  assert.deepEqual(report.summary, { orders: 3, pendingOrders: 0, profitMyr: "-155.70" });
  assert.deepEqual(report.rows.map(row => [row.day, row.channel, row.profitMyr]), [
    ["2026-12-21", "LAZADA_MY", "-109.75"], ["2026-12-21", "SHOPEE_MY", "-110.25"], ["2026-12-21", "WEBSITE", "64.30"],
  ]);
  assert.deepEqual(report.rows.map(row => row.refundedOrders), [1, 1, 1]);
  const priorDay = await fetch(origin + "/reports/profit?from=2026-12-20&to=2026-12-20", auth);
  assert.deepEqual((await priorDay.json() as ReportProfitView).summary, { orders: 0, pendingOrders: 0, profitMyr: null });
  assert.equal((await fetch(origin + "/reports/profit?from=2026-02-31&to=2026-12-21", auth)).status, 400);

  const shopee = orders.find(order => order.channel === "SHOPEE_MY")!;
  try {
    await prisma.settlementSnapshot.update({ where: { orderId: shopee.id }, data: { confirmed: false } });
    const pending = await (await fetch(reportUrl, auth)).json() as ReportProfitView;
    assert.deepEqual(pending.summary, { orders: 3, pendingOrders: 1, profitMyr: "-45.45" });
    assert.equal(pending.rows.find(row => row.channel === "SHOPEE_MY")?.profitMyr, null);
  } finally {
    await prisma.settlementSnapshot.update({ where: { orderId: shopee.id }, data: { confirmed: true } });
  }

  assert.equal((await fetch(origin + "/auth/logout", { ...bearer(tokens.refreshToken), method: "POST" })).status, 204);
  assert.equal((await fetch(reportUrl, auth)).status, 401);
  assert.equal((await fetch(origin + "/auth/session", auth)).status, 401);
  assert.equal((await refresh(tokens.refreshToken)).status, 401);

  const separate = await (await login("password")).json() as AuthTokens;
  const rotated = await (await refresh(separate.refreshToken)).json() as AuthTokens;
  assert.equal((await refresh(separate.refreshToken)).status, 401);
  assert.equal((await refresh(rotated.refreshToken)).status, 401);
  assert.equal((await fetch(reportUrl, bearer(rotated.token))).status, 401);
});

for (const [slug, channel] of [["website", "WEBSITE"], ["shopee", "SHOPEE_MY"], ["lazada", "LAZADA_MY"]] as const) {
  test(slug + " refunds a confirmed unactivated eSIM and keeps a late-issued refunded eSIM hidden", async t => {
    const app = await NestFactory.create(AppModule, { logger: false, abortOnError: false });
    t.after(() => app.close());
    const provider = purchaseTestHooks(app);
    const originalSubmit = provider.submitProviderOrder.bind(provider);
    t.mock.method(provider, "submitProviderOrder", async (order: PurchaseProviderOrder) => {
      const orderNo = await originalSubmit(order);
      await prisma.mockProviderPurchase.update({
        where: { idempotencyKey: order.idempotencyKey }, data: { readyAt: new Date(Date.now() + 60_000) },
      });
      return orderNo;
    });
    await app.listen(0, "127.0.0.1");

    const variant = await prisma.listingDetail.findFirstOrThrow({ where: { channel }, orderBy: { sellerSku: "asc" } });
    const buyerToken = randomUUID();
    const externalOrderId = randomUUID().replaceAll("-", "");
    const base = "/orders/" + slug;
    const website = {
      checkoutId: externalOrderId, buyerToken,
      paidAmountMyr: variant.confirmedPriceMyr?.mul(3).toFixed(2),
      items: [{ sellerSku: variant.sellerSku, quantity: 3 }],
    };
    const input = slug === "website" ? website : slug === "shopee"
      ? shopeeOrderFixture(externalOrderId, variant.sellerSku, true)
      : lazadaOrderFixture(externalOrderId, variant.sellerSku, true);
    const order = await request<{ id: string }>(app, base, checkoutToken, 200, input);
    const [unactivated, other, inFlight] = await waitFor(() => prisma.esimUnit.findMany({
      where: { orderItem: { orderId: order.id } }, include: { orderItem: true }, orderBy: { id: "asc" },
    }), units => units.length === 3 && units.every(unit => unit.procurementState === "WAITING_PROVIDER"));
    const read = async () => {
      const view = await request<OrdersBuyerOrder>(app, base + "/" + order.id, slug === "website" ? buyerToken : checkoutToken, 200);
      return view.items.flatMap(item => item.units);
    };
    const providerAck = { code: "0000", msg: "success" };
    const issue = async (unit: EsimUnit) => {
      assert.ok(unit.providerOrderNo);
      const fixture = await prisma.mockProviderPurchase.findUniqueOrThrow({ where: { idempotencyKey: unit.idempotencyKey } });
      const result = signedProviderResult(unit.idempotencyKey, "0000", "success", {
        orderNo: unit.providerOrderNo, channelOrderNo: unit.providerReference,
        iccid: "89000" + String(fixture.id).padStart(15, "0"), qrCode: "LPA:1$mock-esim.invalid$" + unit.idempotencyKey,
      });
      assert.deepEqual(await sendAndProcessWebhook(app, result), providerAck);
    };
    await issue(unactivated);
    await issue(other);
    const issued = await prisma.esimUnit.findUniqueOrThrow({ where: { id: unactivated.id } });
    const observedAt = new Date();
    assert.deepEqual(await reportUsage(app, issued, "NOTACTIVE", observedAt), providerAck);
    const before = await read();
    assert.ok(before.find(unit => unit.id === unactivated.id)?.lpa);
    const originalOther = before.find(unit => unit.id === other.id);
    assert.ok(originalOther?.lpa);

    const refund = async (unit: typeof unactivated) => {
      const requestId = randomUUID();
      const amount = unit.orderItem.unitPriceMyr.toFixed(2);
      const websiteBody = { orderId: order.id, requestId, unitId: unit.id };
      const path = base + "/refunds";
      const makeNotice = (paid: boolean) => slug === "website" ? websiteBody :
        marketplaceRefundFixture(slug, externalOrderId, unit.orderItem.externalLineId, requestId, paid, amount, unit.id);
      const receipt = await request<{ id: string; unitId: string; state: string }>(
        app, path, slug === "website" ? buyerToken : checkoutToken, 200, makeNotice(false),
      );
      assert.equal(receipt.state, "REQUESTED");
      const held = (await read()).find(row => row.id === unit.id);
      assert.equal(held?.qrAccessState, "HELD");
      assert.equal(held?.lpa, undefined);
      const completionPath = slug === "website" ? path + "/" + receipt.id + "/complete" : path;
      const paid = await request<{ buyerPaidBackMyr: string; state: string }>(
        app, completionPath, checkoutToken, 200, slug === "website" ? {} : makeNotice(true),
      );
      assert.equal(paid.state, "PAID");
      assert.equal(paid.buyerPaidBackMyr, amount);
      return receipt.id;
    };

    const unactivatedId = await refund(unactivated);
    const credit = { providerCreditUsd: issued.costUsdSnapshot!.toFixed(2) };
    const credited = await request<{ providerCreditUsd: string }>(
      app, "/refunds/" + unactivatedId + "/provider-credit", adminToken, 200, credit, "PATCH",
    );
    assert.equal(credited.providerCreditUsd, credit.providerCreditUsd);
    const unactivatedRefund = await prisma.refundUnit.findUniqueOrThrow({ where: { refundCaseId: unactivatedId } });
    assert.equal(unactivatedRefund.usageStateAtRequest, "NOT_ACTIVATED");
    assert.deepEqual(unactivatedRefund.usageObservedAtRequest, observedAt);

    const lateId = await refund(inFlight);
    const beforeCallback = await prisma.esimUnit.findUniqueOrThrow({ where: { id: inFlight.id } });
    assert.equal(beforeCallback.procurementState, "WAITING_PROVIDER");
    assert.equal(beforeCallback.qrAccessState, "REVOKED");
    assert.equal(beforeCallback.lpaPayload, null);
    await issue(inFlight);
    await issue(inFlight);
    const afterCallback = await prisma.esimUnit.findUniqueOrThrow({ where: { id: inFlight.id } });
    assert.equal(afterCallback.procurementState, "ISSUED");
    assert.ok(afterCallback.iccid && afterCallback.lpaPayload && afterCallback.issuedAt);
    assert.equal(afterCallback.qrAccessState, "REVOKED");
    const inFlightRefund = await prisma.refundUnit.findUniqueOrThrow({ where: { refundCaseId: lateId } });
    assert.equal(inFlightRefund.usageStateAtRequest, "UNKNOWN");

    const issuedOther = await prisma.esimUnit.findUniqueOrThrow({ where: { id: other.id } });
    assert.ok(issuedOther.iccid);
    assert.deepEqual(await sendAndProcessWebhook(app, signedUsageEvent(4, {
      iccid: issuedOther.iccid, state: "Installed", installTime: observedAt.toISOString(),
    })), providerAck);
    await reportUsage(app, issuedOther, "NOTACTIVE", new Date());
    assert.equal((await prisma.esimUnit.findUniqueOrThrow({ where: { id: other.id } })).usageState, "INSTALLED");
    const final = await read();
    assert.equal(final.find(unit => unit.id === inFlight.id)?.lpa, undefined);
    assert.equal(final.find(unit => unit.id === unactivated.id)?.lpa, undefined);
    assert.deepEqual(final.find(unit => unit.id === other.id), originalOther);
    const keys = [unactivated, other, inFlight].map(unit => unit.idempotencyKey);
    assert.equal(await prisma.mockProviderPurchase.count({ where: { idempotencyKey: { in: keys } } }), 3);
    t.diagnostic(slug + " preserved NOT_ACTIVATED evidence and kept the late-issued refunded QR hidden after callback replay.");
  });
}

test("delayed marketplace orders appear on the actual Malaysian payment day", async t => {
  const app = await NestFactory.create(AppModule, { logger: false, abortOnError: false });
  t.after(() => app.close());
  await app.listen(0, "127.0.0.1");

  const shopeeSku = await prisma.listingDetail.findFirstOrThrow({ where: { channel: "SHOPEE_MY", productCode: demoProductCode } });
  const lazadaSku = await prisma.listingDetail.findFirstOrThrow({ where: { channel: "LAZADA_MY", productCode: demoProductCode } });
  const shopeeTime = new Date("2024-03-18T23:59:59+08:00");
  const lazadaTime = "2024-03-19T00:00:00+08:00";
  const shopee = shopeeOrderFixture(randomUUID(), shopeeSku.sellerSku, true);
  shopee.orderDetail.response.order_list[0].pay_time = shopeeTime.getTime() / 1_000;
  const shopeeReceipt = await request<{ id: string }>(app, "/orders/shopee", checkoutToken, 200, shopee);
  const lazada = lazadaOrderFixture(randomUUID(), lazadaSku.sellerSku, true);
  const lazadaReceipt = await request<{ id: string }>(app, "/orders/lazada", checkoutToken, 200, lazada);
  const readOrder = (id: string) => prisma.order.findUniqueOrThrow({ where: { id } });
  assert.equal((await readOrder(lazadaReceipt.id)).paidAtFromSource, false);
  assert.deepEqual(await request(app, "/orders/lazada", checkoutToken, 200, {
    ...lazada, payment: { ...lazada.payment, paidAt: lazadaTime },
  }), { id: lazadaReceipt.id, replay: true });
  assert.deepEqual((await readOrder(shopeeReceipt.id)).paidAt, shopeeTime);
  assert.deepEqual((await readOrder(lazadaReceipt.id)).paidAt, new Date(lazadaTime));
  assert.deepEqual(await request(app, "/orders/lazada", checkoutToken, 200, lazada), { id: lazadaReceipt.id, replay: true });
  await request(app, "/orders/lazada", checkoutToken, 409, {
    ...lazada, payment: { ...lazada.payment, paidAt: "2024-03-19T01:00:00+08:00" },
  });

  const report = await request<ReportProfitView>(app, "/reports/profit?from=2024-03-18&to=2024-03-19", adminToken, 200);
  assert.deepEqual(report.rows.map(row => [row.day, row.channel, row.orders]), [
    ["2024-03-19", "LAZADA_MY", 1], ["2024-03-18", "SHOPEE_MY", 1],
  ]);
});

test("a paid refund cancels a claimed eSIM before the provider dispatch", async t => {
  const app = await NestFactory.create(AppModule, { logger: false, abortOnError: false });
  const provider = purchaseTestHooks(app);
  const originalSubmit = provider.submitProviderOrder.bind(provider);
  let dispatchKey: string | undefined;
  let result: string | undefined;
  let attempted = false;
  let resume!: () => void;
  const paused = new Promise<void>(resolve => { resume = resolve; });
  t.after(async () => {
    resume();
    await app.close();
  });
  t.mock.method(provider, "submitProviderOrder", async (order: PurchaseProviderOrder) => {
    dispatchKey = order.idempotencyKey;
    await paused;
    result = await originalSubmit(order);
    attempted = true;
    return result;
  });
  await app.listen(0, "127.0.0.1");

  const variant = await prisma.listingDetail.findFirstOrThrow({ where: { channel: "WEBSITE", productCode: demoProductCode } });
  const buyerToken = randomUUID();
  const order = await request<{ id: string }>(app, "/orders/website", checkoutToken, 200, {
    checkoutId: randomUUID(), buyerToken, paidAmountMyr: variant.confirmedPriceMyr!.toFixed(2),
    items: [{ sellerSku: variant.sellerSku, quantity: 1 }],
  });
  const readUnit = () => prisma.esimUnit.findFirstOrThrow({ where: { orderItem: { orderId: order.id } } });
  const unit = await waitFor(readUnit, row => row.procurementState === "SUBMITTING");
  await waitFor(async () => dispatchKey, key => key === unit.idempotencyKey);
  const purchaseCount = () => prisma.mockProviderPurchase.count({ where: { idempotencyKey: unit.idempotencyKey } });

  const refund = await request<{ id: string }>(app, "/orders/website/refunds", buyerToken, 200, {
    orderId: order.id, requestId: randomUUID(), unitId: unit.id,
  });
  const paid = await request<{ state: string }>(app, `/orders/website/refunds/${refund.id}/complete`, checkoutToken, 200, {});
  assert.equal(paid.state, "PAID");
  assert.equal(await purchaseCount(), 0);
  resume();
  await waitFor(async () => attempted, done => done);
  assert.equal(result, undefined);
  assert.equal(await purchaseCount(), 0);

  const canceled = await readUnit();
  assert.equal(canceled.procurementState, "CANCELED");
  assert.equal(canceled.qrAccessState, "REVOKED");
  assert.equal(canceled.lpaPayload, null);
  const profit = await request<ProfitView>(app, "/profits/" + order.id, adminToken, 200);
  assert.equal(profit.purchaseCostMyr, "0.00");
});

test("provider results can arrive before acceptance, fail without delivery, and retry a timed-out purchase with the original key", async t => {
  const app = await NestFactory.create(AppModule, { logger: false, abortOnError: false });
  t.after(() => app.close());
  await app.listen(0, "127.0.0.1");

  const webhookPath = "/purchases/provider-webhook";
  const ack = { code: "0000", msg: "success" };
  const send = (body: unknown, status = 200) => request(app, webhookPath, checkoutToken, status, body);
  const unmatchedKey = randomUUID();
  const unmatched = signedProviderResult(unmatchedKey, "5044", "No card available");
  await send({ ...unmatched, msg: "Modified after signing" }, 401);
  assert.equal(await prisma.purchaseProviderEvent.count({ where: { idempotencyKey: unmatchedKey } }), 0);
  assert.deepEqual(await send(unmatched), ack);
  assert.deepEqual(await send(unmatched), ack);
  await waitFor(() => prisma.purchaseProviderEvent.count({ where: { idempotencyKey: unmatchedKey } }), count => count === 1);

  const provider = purchaseTestHooks(app);
  const originalSubmit = provider.submitProviderOrder.bind(provider);
  const attempts: PurchaseProviderOrder[] = [];
  const snapshots = new Map<string, string>();
  const earlyReplies: unknown[] = [];
  let timeoutKey = "";
  let earlyKey = "";
  let failureKey = "";
  const submit = t.mock.method(provider, "submitProviderOrder", async (command: PurchaseProviderOrder) => {
    attempts.push(command);
    const orderNo = (await originalSubmit(command))!;
    const row = await prisma.mockProviderPurchase.findUniqueOrThrow({ where: { idempotencyKey: command.idempotencyKey } });
    if (!timeoutKey) {
      timeoutKey = command.idempotencyKey;
      await prisma.mockProviderPurchase.update({ where: { id: row.id }, data: { readyAt: new Date(Date.now() + 60_000) } });
      return undefined;
    }
    if (command.idempotencyKey === timeoutKey) {
      await prisma.mockProviderPurchase.update({ where: { id: row.id }, data: { readyAt: new Date() } });
      return orderNo;
    }

    const unit = await prisma.esimUnit.findUniqueOrThrow({ where: { idempotencyKey: command.idempotencyKey } });
    snapshots.set(command.idempotencyKey, unit.procurementState + ":" + unit.providerOrderNo);
    const refs = { orderNo, channelOrderNo: command.channelOrderNo };
    if (!earlyKey) {
      earlyKey = command.idempotencyKey;
      const callback = signedProviderResult(earlyKey, "0000", "success", {
        ...refs, iccid: "89000" + String(row.id).padStart(15, "0"),
        qrCode: "LPA:1$mock-esim.invalid$" + earlyKey,
      });
      earlyReplies.push(await sendAndProcessWebhook(app, callback), await sendAndProcessWebhook(app, callback));
    } else {
      failureKey = command.idempotencyKey;
      const callback = signedProviderResult(failureKey, "5044", "No card available", refs);
      earlyReplies.push(await sendAndProcessWebhook(app, callback), await sendAndProcessWebhook(app, callback));
    }
    return orderNo;
  });

  const variant = await prisma.listingDetail.findFirstOrThrow({ where: { channel: "WEBSITE", productCode: demoProductCode } });
  const buyerToken = randomUUID();
  const order = await request<{ id: string }>(app, "/orders/website", checkoutToken, 200, {
    checkoutId: randomUUID(), buyerToken, paidAmountMyr: variant.confirmedPriceMyr!.mul(3).toFixed(2),
    items: [{ sellerSku: variant.sellerSku, quantity: 3 }],
  });
  const read = () => prisma.esimUnit.findMany({ where: { orderItem: { orderId: order.id } } });
  const units = await waitFor(read, rows => rows.length === 3 &&
    rows.every(row => row.procurementState === "ISSUED" || row.procurementState === "FAILED"));
  const keys = units.map(row => row.idempotencyKey);
  await waitFor(() => prisma.mockProviderPurchase.count({ where: { idempotencyKey: { in: keys }, processedAt: null } }),
    pending => pending === 0);

  assert.equal(submit.mock.callCount(), 4);
  assert.deepEqual(earlyReplies, [ack, ack, ack, ack]);
  assert.deepEqual(attempts.filter(entry => entry.idempotencyKey === timeoutKey), [attempts[0], attempts[0]]);
  assert.equal(await prisma.mockProviderPurchase.count({ where: { idempotencyKey: { in: keys } } }), 3);
  assert.equal(snapshots.get(earlyKey), "SUBMITTING:null");
  assert.equal(snapshots.get(failureKey), "SUBMITTING:null");
  const issued = units.find(unit => unit.idempotencyKey === earlyKey)!;
  assert.equal(issued.procurementState, "ISSUED");
  assert.ok(issued.issuedAt && issued.providerOrderNo && issued.iccid);
  assert.equal(units.find(unit => unit.idempotencyKey === timeoutKey)?.procurementState, "ISSUED");
  const failed = units.find(unit => unit.idempotencyKey === failureKey)!;
  assert.equal(failed.procurementState, "FAILED");
  assert.equal(failed.providerErrorCode, "5044");
  assert.equal(failed.providerErrorMessage, "No card available");
  assert.equal(failed.issuedAt, null);
  assert.equal(failed.lpaPayload, null);
  assert.deepEqual(await read(), units);

  const buyerOrder = await request<OrdersBuyerOrder>(app, "/orders/website/" + order.id, buyerToken, 200);
  assert.equal(buyerOrder.items[0].units.filter(unit => unit.lpa).length, 2);
  assert.equal(buyerOrder.items[0].units.find(unit => unit.id === failed.id)?.lpa, undefined);
  const profit = await request<ProfitView>(app, "/profits/" + order.id, adminToken, 200);
  assert.equal(profit.netRevenueMyr, "235.80");
  assert.equal(profit.purchaseCostMyr, "104.80");
  assert.equal(profit.units.find(unit => unit.unitId === failed.id)?.purchaseCostMyr, "0.00");
  assert.equal(profit.profitMyr, "131.00");
  t.diagnostic("A lost acceptance response reused the same purchase key. Signed early success and failure were replayed without duplicate issuance. The failed eSIM has no LPA.");
});

test("a persisted provider result is reconciled before the worker can submit a duplicate purchase", async t => {
  const app = await NestFactory.create(AppModule, { logger: false, abortOnError: false });
  t.after(() => app.close());
  const purchase = app.get(PurchaseService);
  const pausedWorker = t.mock.method(purchase, "schedulePendingPurchases", () => {});
  await app.listen(0, "127.0.0.1");

  const variant = await prisma.listingDetail.findFirstOrThrow({ where: { channel: "WEBSITE", productCode: demoProductCode } });
  const order = await request<{ id: string }>(app, "/orders/website", checkoutToken, 200, {
    checkoutId: randomUUID(), buyerToken: randomUUID(), paidAmountMyr: variant.confirmedPriceMyr!.toFixed(2),
    items: [{ sellerSku: variant.sellerSku, quantity: 1 }],
  });
  const unit = await prisma.esimUnit.findFirstOrThrow({ where: { orderItem: { orderId: order.id } } });
  assert.equal(unit.procurementState, "NEW");
  const readProfit = () => request<ProfitView>(app, "/profits/" + order.id, adminToken, 200);
  const notYetPurchased = await readProfit();
  assert.deepEqual(notYetPurchased.pendingReasons, ["PROCUREMENT_PENDING"]);
  assert.equal(notYetPurchased.purchaseCostMyr, null);
  assert.equal(notYetPurchased.profitMyr, null);
  const early = signedProviderResult(unit.idempotencyKey, "0000", "success", {
    orderNo: "TEST-PROVIDER-" + unit.idempotencyKey, channelOrderNo: unit.providerReference,
    iccid: "8997250230000111194", qrCode: "LPA:1$test-provider.invalid$" + unit.idempotencyKey,
  });
  assert.deepEqual(await sendAndProcessWebhook(app, early),
    { code: "0000", msg: "success" });
  assert.equal(await prisma.purchaseProviderEvent.count({ where: { idempotencyKey: unit.idempotencyKey } }), 1);

  const pricingBefore = await prisma.pricingConfig.findUniqueOrThrow({ where: { id: "default" } });
  try {
    await prisma.pricingConfig.update({ where: { id: "default" }, data: { usdToMyrRate: "4.123" } });
    pausedWorker.mock.restore();
    purchase.schedulePendingPurchases();
    const issued = await waitFor(() => prisma.esimUnit.findUniqueOrThrow({ where: { id: unit.id } }),
      row => row.procurementState === "ISSUED");
    assert.equal(issued.lpaPayload, early.data.orderInfo?.qrCode);
  } finally {
    await prisma.pricingConfig.update({ where: { id: "default" }, data: { usdToMyrRate: pricingBefore.usdToMyrRate } });
  }
  assert.equal(await prisma.purchaseProviderEvent.count({ where: { idempotencyKey: unit.idempotencyKey } }), 0);
  assert.equal(await prisma.mockProviderPurchase.count({ where: { idempotencyKey: unit.idempotencyKey } }), 0);
  const decimalFx = await readProfit();
  assert.equal(decimalFx.units[0].fxUsdToMyr, "4.123");
  assert.equal(decimalFx.purchaseCostMyr, "54.01");
  assert.equal(decimalFx.profitMyr, "24.59");
});


test("a missing provider callback is recovered by looking up the original purchase key", async t => {
  const app = await NestFactory.create(AppModule, { logger: false, abortOnError: false });
  t.after(() => app.close());
  const provider = purchaseTestHooks(app);
  const originalSubmit = provider.submitProviderOrder.bind(provider);
  const submit = t.mock.method(provider, "submitProviderOrder", async (order: PurchaseProviderOrder) => {
    const result = await originalSubmit(order);
    await prisma.mockProviderPurchase.update({
      where: { idempotencyKey: order.idempotencyKey }, data: { processedAt: new Date() },
    });
    return result;
  });
  const lookup = t.mock.method(provider, "lookupMockResult");
  await app.listen(0, "127.0.0.1");
  const variant = await prisma.listingDetail.findFirstOrThrow({ where: { channel: "WEBSITE", productCode: demoProductCode } });
  const buyerToken = randomUUID();
  const order = await request<{ id: string }>(app, "/orders/website", checkoutToken, 200, {
    checkoutId: randomUUID(), buyerToken, paidAmountMyr: variant.confirmedPriceMyr!.toFixed(2),
    items: [{ sellerSku: variant.sellerSku, quantity: 1 }],
  });
  const readUnit = () => prisma.esimUnit.findFirstOrThrow({ where: { orderItem: { orderId: order.id } } });
  const pending = await waitFor(readUnit, row => row.procurementState === "WAITING_PROVIDER");
  assert.equal(lookup.mock.callCount(), 0);
  await prisma.esimUnit.update({ where: { id: pending.id }, data: { submittedAt: new Date(Date.now() - 31_000) } });
  const issued = await waitFor(readUnit, row => row.procurementState === "ISSUED");
  assert.equal(issued.providerOrderNo, pending.providerOrderNo);
  assert.equal(submit.mock.callCount(), 1);
  assert.deepEqual(lookup.mock.calls.map(call => call.arguments[0]), [pending.idempotencyKey]);
  assert.equal(await prisma.mockProviderPurchase.count({ where: { idempotencyKey: pending.idempotencyKey } }), 1);
  const delivery = await request<OrdersBuyerOrder>(app, "/orders/website/" + order.id, buyerToken, 200);
  assert.equal(delivery.items[0].units[0].lpa, issued.lpaPayload);
  assert.ok(issued.lpaPayload);
});

test("the provider webhook saves an unmatched event while business SQLite is locked", async t => {
  const app = await NestFactory.create(AppModule, { logger: false, abortOnError: false });
  t.after(() => app.close());
  t.mock.method(app.get(PurchaseService), "schedulePendingPurchases", () => {});
  await app.listen(0, "127.0.0.1");

  let locked = false;
  const writer = prisma.$transaction(async tx => {
    await tx.$executeRaw`UPDATE "PricingConfig" SET "id" = "id" WHERE "id" = 'default'`;
    locked = true;
    await sleep(1_200);
  });
  const idempotencyKey = randomUUID();
  const event = signedProviderResult(idempotencyKey, "5044", "No card available");
  try {
    await waitFor(async () => locked, ready => ready);
    const started = performance.now();
    const ack = await request(app, "/purchases/provider-webhook", checkoutToken, 200, event);
    const elapsedMs = performance.now() - started;
    assert.deepEqual(ack, { code: "0000", msg: "success" });
    assert.ok(await purchaseTestHooks(app).hasPendingInboxResult(idempotencyKey));
    assert.equal(await prisma.purchaseProviderEvent.count({ where: { idempotencyKey } }), 0);
    t.diagnostic(`Durable ACK after ${Math.round(elapsedMs)} ms with a 1,200 ms SQLite write lock.`);
  } finally {
    await writer;
  }
  await waitFor(() => prisma.purchaseProviderEvent.count({ where: { idempotencyKey } }), count => count === 1);
});

test("inbox health reports backlog while the worker is paused and drains a concurrent callback burst", async t => {
  const app = await NestFactory.create(AppModule, { logger: false, abortOnError: false });
  t.after(() => app.close());
  const inbox = purchaseTestHooks(app);
  const paused = t.mock.method(inbox, "readReadyInboxEvents", async () => []);
  await app.listen(0, "127.0.0.1");
  const keys = Array.from({ length: 12 }, () => randomUUID());
  const ackMs = await Promise.all(keys.map(async key => {
    const start = performance.now();
    await request(app, "/purchases/provider-webhook", checkoutToken, 200, signedProviderResult(key, "5044", "No card available"));
    return Math.round(performance.now() - start);
  }));
  const metrics = await request<{ pending: number; oldestPendingMs: number; retrying: number }>(app, "/purchases/inbox/health", adminToken, 200);
  assert.equal(metrics.pending, keys.length);
  assert.ok(metrics.oldestPendingMs >= 0);
  const started = performance.now();
  paused.mock.restore();
  await waitFor(() => inbox.readInboxStats(), stats => stats.pending === 0);
  const drainMs = Math.round(performance.now() - started);
  assert.equal(await prisma.purchaseProviderEvent.count({ where: { idempotencyKey: { in: keys } } }), keys.length);
  ackMs.sort((a, b) => a - b);
  t.diagnostic(`Local burst of ${keys.length}: ACK p50 ${ackMs[5]} ms, p95 ${ackMs[11]} ms, drain ${drainMs} ms.`);
});

async function prepareProviderCallback(t: import("node:test").TestContext) {
  const app = await NestFactory.create(AppModule, { logger: false, abortOnError: false });
  t.after(() => app.close());
  const provider = purchaseTestHooks(app);
  const originalSubmit = provider.submitProviderOrder.bind(provider);
  t.mock.method(provider, "submitProviderOrder", async (order: PurchaseProviderOrder) => {
    const providerOrderNo = await originalSubmit(order);
    await prisma.mockProviderPurchase.update({
      where: { idempotencyKey: order.idempotencyKey }, data: { processedAt: new Date() },
    });
    return providerOrderNo;
  });
  await app.listen(0, "127.0.0.1");
  const variant = await prisma.listingDetail.findFirstOrThrow({ where: { channel: "WEBSITE", productCode: demoProductCode } });
  const buyerToken = randomUUID();
  const order = await request<{ id: string }>(app, "/orders/website", checkoutToken, 200, {
    checkoutId: randomUUID(), buyerToken, paidAmountMyr: variant.confirmedPriceMyr!.toFixed(2),
    items: [{ sellerSku: variant.sellerSku, quantity: 1 }],
  });
  const readUnit = () => prisma.esimUnit.findFirstOrThrow({ where: { orderItem: { orderId: order.id } } });
  const pending = await waitFor(readUnit, unit => unit.procurementState === "WAITING_PROVIDER");
  assert.ok(pending.providerOrderNo);
  const purchase = await prisma.mockProviderPurchase.findUniqueOrThrow({ where: { idempotencyKey: pending.idempotencyKey } });
  const expectedLpa = "LPA:1$mock-esim.invalid$" + pending.idempotencyKey;
  const payload = signedProviderResult(pending.idempotencyKey, "0000", "success", {
    orderNo: pending.providerOrderNo, channelOrderNo: pending.providerReference,
    iccid: "89000" + String(purchase.id).padStart(15, "0"), qrCode: expectedLpa,
  });
  return { app, readUnit, pending, order, buyerToken, expectedLpa, payload };
}

for (const lockMs of [9_500, 12_500]) {
  test(`the provider webhook ACK is independent of a ${lockMs} ms business SQLite write lock`, {
    skip: process.env.RUN_SQLITE_LOCK_TESTS !== "1",
    timeout: 30_000,
  }, async t => {
    const { app, readUnit, pending, order, buyerToken, expectedLpa, payload } = await prepareProviderCallback(t);
    const inbox = purchaseTestHooks(app);
    const send = () => request(app, "/purchases/provider-webhook", checkoutToken, 200, payload);
    const ack = { code: "0000", msg: "success" };
    let lockStarted = 0;
    let lockReleased = 0;
    const writer = prisma.$transaction(async tx => {
      await tx.$executeRaw`UPDATE "PricingConfig" SET "id" = "id" WHERE "id" = 'default'`;
      lockStarted = performance.now();
      await sleep(lockMs);
    }, { timeout: lockMs + 5_000 }).then(() => { lockReleased = performance.now(); });

    try {
      await waitFor(async () => lockStarted, value => value > 0);
      const started = performance.now();
      assert.deepEqual(await send(), ack);
      const firstAckMs = Math.round(performance.now() - started);
      assert.equal(lockReleased, 0, "the ACK must arrive while the business lock is held");
      assert.ok(firstAckMs < 10_000, `first ACK took ${firstAckMs} ms`);
      assert.equal((await readUnit()).procurementState, "WAITING_PROVIDER");
      const duplicateStarted = performance.now();
      assert.deepEqual(await send(), ack);
      const duplicateAckMs = Math.round(performance.now() - duplicateStarted);
      assert.equal(lockReleased, 0);
      assert.equal((await inbox.readReadyInboxEvents()).filter(row => row.event.result?.idempotencyKey === pending.idempotencyKey).length, 1);

      await writer;
      const issued = await waitFor(readUnit, unit => unit.procurementState === "ISSUED");
      const recoveredMsAfterUnlock = Math.round(performance.now() - lockReleased);
      assert.equal(issued.lpaPayload, expectedLpa);
      assert.ok(issued.issuedAt);
      await waitFor(() => inbox.hasPendingInboxResult(pending.idempotencyKey), pending => !pending);
      assert.deepEqual(await sendAndProcessWebhook(app, payload), ack);
      assert.deepEqual(await readUnit(), issued);
      assert.equal(await prisma.mockProviderPurchase.count({ where: { idempotencyKey: pending.idempotencyKey } }), 1);
      const delivered = await request<OrdersBuyerOrder>(app, `/orders/website/${order.id}`, buyerToken, 200);
      assert.deepEqual(delivered.items[0].units.map(unit => unit.lpa), [expectedLpa]);
      t.diagnostic(JSON.stringify({
        lockMs: Math.round(lockReleased - lockStarted), firstAckMs, duplicateAckMs,
        stateDuringLock: pending.procurementState, recoveredMsAfterUnlock,
        finalState: issued.procurementState,
      }));
    } finally {
      await writer;
    }
  });
}

test("provider HTTP lookup records manual review and recovers the same purchase after token renewal", async t => {
  const { app, pending, readUnit } = await prepareProviderCallback(t);
  const unit = await prisma.esimUnit.findUniqueOrThrow({ where: { id: pending.id }, include: { orderItem: true } });
  const calls: { url?: string; auth?: string; body: unknown }[] = [];
  let tokens = 0;
  let available = false;
  const upstream = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    calls.push({ url: req.url, auth: req.headers.authorization, body: JSON.parse(Buffer.concat(chunks).toString()) });
    const result = req.url === "/openapi/oauth/token"
      ? { code: "0000", data: { accessToken: "fixture-" + ++tokens, expires: 3_600 } }
      : req.headers.authorization === "Bearer fixture-1" ? { code: "2003" }
      : { code: "0000", data: { list: available ? [{
        orderNo: "STAGING-ORDER", channelOrderNo: unit.providerReference, productCode: unit.orderItem.productCodeSnapshot,
        orderStatus: "NOTACTIVE", profileStatus: "nodownload", qrCode: "LPA:1$mock-esim.invalid$" + unit.idempotencyKey,
        cardInfo: { iccid: "89000000000000999999" },
      }] : [] } };
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify(result));
  });
  upstream.listen(0, "127.0.0.1");
  await once(upstream, "listening");
  t.after(() => { upstream.close(); });
  const address = upstream.address();
  assert.ok(address && typeof address !== "string");
  const config = { ESIM_PROVIDER_BASE_URL: `http://127.0.0.1:${address.port}/openapi`,
    ESIM_PROVIDER_ACCOUNT_ID: "fixture-account", ESIM_PROVIDER_SECRET: "fixture-secret" };
  for (const [key, value] of Object.entries(config)) {
    const previous = process.env[key];
    process.env[key] = value;
    t.after(() => { if (previous === undefined) delete process.env[key]; else process.env[key] = previous; });
  }

  await prisma.mockProviderPurchase.delete({ where: { idempotencyKey: unit.idempotencyKey } });
  await prisma.esimUnit.update({ where: { id: unit.id }, data: {
    providerOrderNo: null, submittedAt: new Date(Date.now() - 31_000),
  } });
  const pendingReview = await waitFor(readUnit, row => row.providerReviewReason === "NOT_FOUND");
  assert.equal(pendingReview.procurementState, "WAITING_PROVIDER");
  assert.equal(pendingReview.lpaPayload, null);
  const reviewPath = "/purchases/review/" + unit.idempotencyKey;
  await request(app, reviewPath, checkoutToken, 401);
  const review = await request<{ providerReviewReason: string; inboxPending: boolean }>(app, reviewPath, adminToken, 200);
  assert.equal(review.providerReviewReason, "NOT_FOUND");
  assert.equal(review.inboxPending, false);
  assert.deepEqual(calls.slice(0, 4).map(call => [call.url, call.auth]), [
    ["/openapi/oauth/token", undefined], ["/openapi/eSIMApi/v2/order/orders", "Bearer fixture-1"],
    ["/openapi/oauth/token", undefined], ["/openapi/eSIMApi/v2/order/orders", "Bearer fixture-2"],
  ]);
  assert.deepEqual(calls[3].body, { channelOrderNo: unit.providerReference });

  available = true;
  await prisma.esimUnit.update({ where: { id: unit.id }, data: { providerCheckAfter: null, providerOrderNo: "STAGING-ORDER" } });
  const issued = await waitFor(readUnit, row => row.procurementState === "ISSUED");
  assert.equal(issued.idempotencyKey, pending.idempotencyKey);
  assert.deepEqual(issued.providerReviewOpenedAt, pendingReview.providerReviewOpenedAt);
  assert.ok(issued.providerReviewResolvedAt);
  assert.deepEqual(calls[4].body, { orderNo: "STAGING-ORDER" });
  assert.equal(tokens, 2);
});

test("provider retries recover from an inbox write failure and a connection lost before the ACK", async t => {
  const { app, readUnit, pending, expectedLpa, payload } = await prepareProviderCallback(t);
  const inbox = purchaseTestHooks(app);
  const append = inbox.appendInboxEvent.bind(inbox);
  let received = 0;
  let saved = false;
  let allowReply!: () => void;
  const pausedReply = new Promise<void>(resolve => { allowReply = resolve; });
  t.mock.method(inbox, "appendInboxEvent", async (event: Parameters<typeof append>[0]) => {
    const attempt = ++received;
    if (attempt === 1) throw new Error("Simulated inbox write failure");
    await append(event);
    if (attempt === 2) {
      saved = true;
      await pausedReply;
    }
  });
  await request(app, "/purchases/provider-webhook", checkoutToken, 503, payload);
  const health = await request<{ webhook503SinceStart: number; alerts: string[] }>(app, "/purchases/inbox/health", adminToken, 503);
  assert.equal(health.webhook503SinceStart, 1);
  assert.ok(health.alerts.includes("RECENT_ACK_FAILURE"));
  assert.equal((await readUnit()).procurementState, "WAITING_PROVIDER");
  assert.equal(await inbox.hasPendingInboxResult(pending.idempotencyKey), false);

  const connection = new AbortController();
  const interrupted = fetch((await app.getUrl()) + "/purchases/provider-webhook", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload), signal: connection.signal,
  });
  try {
    await waitFor(async () => saved, done => done);
    connection.abort();
    await assert.rejects(interrupted, { name: "AbortError" });
  } finally {
    connection.abort();
    allowReply();
  }

  const issued = await waitFor(readUnit, row => row.procurementState === "ISSUED");
  assert.deepEqual(await sendAndProcessWebhook(app, payload), { code: "0000", msg: "success" });
  assert.deepEqual(await readUnit(), issued);
  assert.equal(issued.lpaPayload, expectedLpa);
  assert.equal(await prisma.mockProviderPurchase.count({ where: { idempotencyKey: pending.idempotencyKey } }), 1);
});

test("the webhook inbox survives process kills before and after the business commit", { timeout: 25_000 }, async t => {
  const { app, readUnit, pending, order, buyerToken, expectedLpa, payload } = await prepareProviderCallback(t);
  await app.get(PurchaseService).onModuleDestroy();
  const inbox = purchaseTestHooks(app);
  const launch = async (pauseBeforeDelete = false) => {
    const script = `
      require("reflect-metadata");
      const { NestFactory } = require("@nestjs/core");
      const { AppModule } = require("./dist-tools/src/app.module.js");
      const { PurchaseService } = require("./dist-tools/src/purchase/purchase.service.js");
      (async () => {
        const app = await NestFactory.create(AppModule, { logger: false, abortOnError: false });
        if (${pauseBeforeDelete}) {
          app.get(PurchaseService).completeInboxEvent = () => new Promise(() => {});
        }
        await app.listen(0, "127.0.0.1");
        process.send(await app.getUrl());
      })().catch(error => { console.error(error); process.exit(1); });
    `;
    const child = spawn(process.execPath, ["-e", script], { cwd: projectRoot, stdio: ["ignore", "ignore", "inherit", "ipc"] });
    const exited = once(child, "exit");
    const kill = async () => {
      child.kill("SIGKILL");
      return exited;
    };
    t.after(kill);
    const [url] = await once(child, "message", { signal: AbortSignal.timeout(5_000) });
    assert.equal(typeof url, "string");
    return { url: url as string, kill };
  };
  const send = async (origin: string) => {
    const response = await fetch(origin + "/purchases/provider-webhook", {
      method: "POST", headers: { "content-type": "application/json", connection: "close" },
      body: JSON.stringify(payload), signal: AbortSignal.timeout(5_000),
    });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { code: "0000", msg: "success" });
  };

  const first = await launch();
  let locked = false;
  let unlock!: () => void;
  const held = new Promise<void>(resolve => { unlock = resolve; });
  const writer = prisma.$transaction(async tx => {
    await tx.$executeRaw`UPDATE "PricingConfig" SET "id" = "id" WHERE "id" = 'default'`;
    locked = true;
    await held;
  }, { timeout: 10_000 });
  try {
    await waitFor(async () => locked, ready => ready);
    await send(first.url);
    assert.deepEqual(await first.kill(), [null, "SIGKILL"]);
    assert.ok(await inbox.hasPendingInboxResult(pending.idempotencyKey));
    assert.equal((await readUnit()).procurementState, "WAITING_PROVIDER");
  } finally {
    unlock();
    await writer;
  }

  const second = await launch(true);
  const issued = await waitFor(readUnit, row => row.procurementState === "ISSUED");
  assert.equal(issued.lpaPayload, expectedLpa);
  assert.ok(await inbox.hasPendingInboxResult(pending.idempotencyKey));
  assert.deepEqual(await second.kill(), [null, "SIGKILL"]);

  const third = await launch();
  await waitFor(() => inbox.hasPendingInboxResult(pending.idempotencyKey), pending => !pending);
  await Promise.all([send(third.url), send(third.url), send(third.url)]);
  await waitFor(() => inbox.hasPendingInboxResult(pending.idempotencyKey), pending => !pending);
  assert.deepEqual(await readUnit(), issued);
  assert.equal(await prisma.mockProviderPurchase.count({ where: { idempotencyKey: pending.idempotencyKey } }), 1);
  const response = await fetch(third.url + `/orders/website/${order.id}`, {
    headers: { authorization: "Bearer " + buyerToken }, signal: AbortSignal.timeout(5_000),
  });
  assert.equal(response.status, 200);
  const delivered = await response.json() as OrdersBuyerOrder;
  assert.deepEqual(delivered.items[0].units.map(row => row.lpa), [expectedLpa]);
  t.diagnostic("First restart applied the saved callback without a repost. Second restart and three concurrent replays preserved one purchase and one LPA.");
});

for (const [slug, channel] of [["website", "WEBSITE"], ["shopee", "SHOPEE_MY"], ["lazada", "LAZADA_MY"]] as const) {
  test(slug + " restores delivery after refund rejection or withdrawal and keeps a paid refund revoked", async t => {
    const app = await NestFactory.create(AppModule, { logger: false, abortOnError: false });
    t.after(() => app.close());
    await app.listen(0, "127.0.0.1");
    const variant = await prisma.listingDetail.findFirstOrThrow({ where: { channel, productCode: demoProductCode } });
    const buyerToken = randomUUID();
    const externalOrderId = randomUUID();
    const base = "/orders/" + slug;
    const fixture = slug === "website" ? {
      checkoutId: externalOrderId, buyerToken, paidAmountMyr: variant.confirmedPriceMyr!.toFixed(2),
      items: [{ sellerSku: variant.sellerSku, quantity: 1 }],
    } : {
      ...(slug === "shopee" ? shopeeOrderFixture(externalOrderId, variant.sellerSku, true) :
        lazadaOrderFixture(externalOrderId, variant.sellerSku, true)), buyerToken,
    };
    const order = await request<{ id: string }>(app, base, checkoutToken, 200, fixture);
    const deliveryPath = base + (slug === "website" ? `/${order.id}` : `/${externalOrderId}/delivery`);
    const read = () => request<OrdersBuyerOrder>(app, deliveryPath, buyerToken, 200);
    const issued = await waitFor(read, view => view.items.every(item => item.units.every(row => row.procurementState === "ISSUED")));
    const unit = issued.items[0].units[0];
    assert.ok(unit.lpa);
    const stored = await prisma.esimUnit.findUniqueOrThrow({ where: { id: unit.id }, include: { orderItem: true } });
    const readUnit = async () => (await read()).items.flatMap(item => item.units).find(row => row.id === unit.id)!;
    const refundPath = base + "/refunds";
    const refundAmount = stored.orderItem.unitPriceMyr.toFixed(2);

    const notice = (requestId: string, state: "REQUESTED" | "PAID" | "REJECTED" | "WITHDRAWN") => {
      if (slug === "website") return { orderId: order.id, requestId, unitId: unit.id };
      const fixture = marketplaceRefundFixture(
        slug, externalOrderId, stored.orderItem.externalLineId, requestId, state === "PAID", refundAmount, unit.id,
      );
      if (state === "REJECTED" || state === "WITHDRAWN") {
        if ("returnDetail" in fixture) fixture.returnDetail.response.status = state === "REJECTED" ? "REJECTED" : "CANCELLED";
        else fixture.notification.data.reverse_status = state === "REJECTED" ? "REFUND_REJECTED" : "REFUND_CANCELLED";
      }
      return fixture;
    };
    const askRefund = (requestId: string) => request<{ id: string; state: string }>(
      app, refundPath, slug === "website" ? buyerToken : checkoutToken, 200, notice(requestId, "REQUESTED"),
    );
    const pay = (id: string, requestId: string, status: number) => request<{ state: string }>(
      app, slug === "website" ? `${refundPath}/${id}/complete` : refundPath,
      checkoutToken, status, slug === "website" ? {} : notice(requestId, "PAID"),
    );
    const release = (id: string, requestId: string, decision: "REJECTED" | "WITHDRAWN") => request<{ state: string }>(
      app, slug === "website" ? `${refundPath}/${id}/${decision === "REJECTED" ? "reject" : "withdraw"}` : refundPath,
      slug === "website" && decision === "WITHDRAWN" ? buyerToken : checkoutToken, 200,
      slug === "website" ? {} : notice(requestId, decision),
    );

    const closed: { id: string; requestId: string; decision: "REJECTED" | "WITHDRAWN" }[] = [];
    for (const decision of ["REJECTED", "WITHDRAWN"] as const) {
      const requestId = randomUUID();
      const pending = await askRefund(requestId);
      assert.equal(pending.state, "REQUESTED");
      const held = await readUnit();
      assert.equal(held.qrAccessState, "HELD");
      assert.equal(held.lpa, undefined);
      if (slug === "website") {
        await request(app, `${refundPath}/${pending.id}/withdraw`, randomUUID(), 404, {});
        await request(app, `${refundPath}/${pending.id}/reject`, buyerToken, 401, {});
      }
      assert.equal((await release(pending.id, requestId, decision)).state, decision);
      assert.equal((await askRefund(requestId)).state, decision);
      await pay(pending.id, requestId, 409);
      assert.deepEqual(await readUnit(), unit);
      closed.push({ id: pending.id, requestId, decision });
    }

    const requestId = randomUUID();
    const pending = await askRefund(requestId);
    for (const previous of closed) {
      assert.equal((await release(previous.id, previous.requestId, previous.decision)).state, previous.decision);
      assert.equal((await readUnit()).qrAccessState, "HELD");
    }
    assert.equal((await pay(pending.id, requestId, 200)).state, "PAID");
    assert.equal((await release(pending.id, requestId, "WITHDRAWN")).state, "PAID");
    const revoked = await readUnit();
    assert.equal(revoked.qrAccessState, "REVOKED");
    assert.equal(revoked.lpa, undefined);
    assert.equal(await prisma.refundUnit.count({ where: { esimUnitId: unit.id } }), 3);
    const profit = await request<ProfitView>(app, "/profits/" + order.id, adminToken, 200);
    assert.equal(profit.unconfirmedProviderCreditCount, 1);
  });
}

test("user bootstrap preserves a nonempty table even without an admin username", async () => {
  const service = new UserService(prisma as import("../src/database/prisma.service").PrismaService);
  const existing = await prisma.user.findUniqueOrThrow({ where: { username: "admin" } });
  await prisma.user.update({ where: { id: existing.id }, data: { username: "operator" } });
  try {
    await service.onModuleInit();
    assert.equal(await prisma.user.count(), 1);
    assert.equal(await prisma.user.findUnique({ where: { username: "admin" } }), null);
    const preserved = await prisma.user.findUniqueOrThrow({ where: { id: existing.id } });
    assert.equal(preserved.passwordHash, existing.passwordHash);
    assert.equal(preserved.passwordSalt, existing.passwordSalt);
  } finally {
    await prisma.user.update({ where: { id: existing.id }, data: { username: "admin" } });
  }
});

test("storefront checkout validates a multi-plan total and replays the order", async t => {
  const app = await NestFactory.create(AppModule, { logger: false, abortOnError: false });
  t.after(() => app.close());
  await app.listen(0, "127.0.0.1");
  const origin = await app.getUrl();
  const catalog = await fetch(origin + "/listings/plans?pageSize=2");
  assert.equal(catalog.status, 200);
  const { items: plans } = await catalog.json() as Awaited<ReturnType<ListingService["listPlans"]>>;
  assert.equal(plans.length, 2);
  const totalCents = plans.reduce((sum, plan) => sum + Math.round(Number(plan.priceMyr) * 100), 0);
  const payment = {
    checkoutId: randomUUID(),
    buyerToken: randomUUID(),
    paidAmountMyr: (totalCents / 100).toFixed(2),
    items: plans.map(plan => ({ sellerSku: plan.sellerSku, quantity: 1 })),
  };
  const submit = (paidAmountMyr: string, path = "/orders/website/checkout") => fetch(origin + path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...payment, paidAmountMyr }),
  });
  assert.equal((await submit(payment.paidAmountMyr, "/orders/website")).status, 401);
  assert.equal((await submit(((totalCents + 1) / 100).toFixed(2))).status, 400);
  const response = await submit(payment.paidAmountMyr);
  assert.equal(response.status, 200);
  const { id, replay } = await response.json() as { id: string; replay: boolean };
  assert.equal(replay, false);
  const retried = await submit(payment.paidAmountMyr);
  assert.equal(retried.status, 200);
  assert.deepEqual(await retried.json(), { id, replay: true });

  const orderPath = "/orders/website/" + id;
  await request(app, orderPath, randomUUID(), 404);
  await request(app, orderPath + "/delivery", payment.buyerToken, 400);
  await request(app, "/orders/website/polling", checkoutToken, 400, {});
  const order = await waitFor(
    () => request<OrdersBuyerOrder & { paidAmountMyr: string }>(app, orderPath, payment.buyerToken, 200),
    order => order.items.every(item => item.units.every(unit => unit.lpa)),
  );
  assert.equal(order.paidAmountMyr, payment.paidAmountMyr);
  assert.deepEqual(order.items.map(item => item.units.length), [1, 1]);
});
