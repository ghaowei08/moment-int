import "reflect-metadata";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, rmdirSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, before, test } from "node:test";
import { NestFactory } from "@nestjs/core";
import { Prisma, PrismaClient } from "@prisma/client";
import { seedCatalogue } from "../prisma/seed";
import { AppModule } from "../src/app.module";
import type { PricingDetailView, PricingUpdate } from "../src/interface/pricing.interface";
import { LazadaPricingManager } from "../src/channels/lazada/lazada-pricing.manager";
import { ProductService } from "../src/product/product.service";

const projectRoot = resolve(__dirname, "../..");
const tempDirectory = mkdtempSync(join(tmpdir(), "moment-pricing-"));
const databasePath = join(tempDirectory, "pricing.db");
const databaseUrl = "file:" + databasePath.replaceAll("\\", "/");
const token = randomUUID();
const prisma = new PrismaClient({ datasourceUrl: databaseUrl });
let app: Awaited<ReturnType<typeof NestFactory.create>> | undefined;
let baseUrl: string;

before(async () => {
  writeFileSync(databasePath, "", { flag: "wx" });
  process.env.NODE_ENV = "test";
  process.env.TEST_DATABASE_URL = databaseUrl;
  const schemaPath = join(tempDirectory, "schema.prisma");
  writeFileSync(schemaPath, readFileSync(join(projectRoot, "prisma/schema.prisma"), "utf8")
    .replace('"file:./dev.db"', JSON.stringify(databaseUrl)));
  cpSync(join(projectRoot, "prisma/migrations"), join(tempDirectory, "migrations"), { recursive: true });
  process.env.WEBSITE_CHECKOUT_TOKEN = token;
  execFileSync(process.execPath, [join(projectRoot, "node_modules/prisma/build/index.js"), "migrate", "deploy", "--schema", schemaPath], {
    cwd: projectRoot, env: process.env, stdio: "pipe",
  });
  await seedCatalogue(prisma, await new ProductService().load());
  app = await NestFactory.create(AppModule, { logger: false, abortOnError: false });
  await app.listen(0, "127.0.0.1");
  baseUrl = await app.getUrl();
});

after(async () => {
  await app?.close();
  await prisma.$disconnect();
  rmSync(join(tempDirectory, "migrations"), { recursive: true, force: true });
  for (const file of readdirSync(tempDirectory)) unlinkSync(join(tempDirectory, file));
  rmdirSync(tempDirectory);
});

async function request<T>(path: string, method: "GET" | "PATCH" | "POST", expected: number, body?: unknown, auth = token) {
  const response = await fetch(baseUrl + path, {
    method,
    headers: { authorization: "Bearer " + auth, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(5_000),
  });
  const data: unknown = await response.json();
  assert.equal(response.status, expected, JSON.stringify(data));
  return data as T;
}

const pricePath = (id: string) => "/listing-details/" + id + "/price";
const override = (id: string, value: string | null) =>
  request<PricingDetailView>(pricePath(id), "PATCH", 200, { overridePriceMyr: value });

test("website price override applies to checkout, stays channel-specific and can be cleared", async () => {
  const website = await prisma.listingDetail.findFirstOrThrow({ where: { channel: "WEBSITE" } });
  const marketplaceDetails = await prisma.listingDetail.findMany({
    where: { productCode: website.productCode, channel: { not: "WEBSITE" } },
    orderBy: { channel: "asc" },
  });
  assert.equal(marketplaceDetails.length, 2);
  const newPrice = website.basePriceMyr.add("1.25").toFixed(2);
  const removedPath = "/admin" + pricePath(website.id);
  assert.equal((await request<{ error: string }>(removedPath, "GET", 404)).error, "Not Found");
  await request(removedPath, "PATCH", 404, { overridePriceMyr: newPrice });
  assert.equal((await request<PricingDetailView>(pricePath(website.id), "GET", 200)).listingDetailId, website.id);
  await request(pricePath(website.id), "PATCH", 401, { overridePriceMyr: newPrice }, randomUUID());
  await request(pricePath(website.id), "PATCH", 400, { overridePriceMyr: "0.00" });

  const changed = await override(website.id, newPrice);
  assert.equal(changed.syncState, "SYNCED");
  assert.equal(changed.overridePriceMyr, newPrice);
  assert.equal(changed.confirmedPriceMyr, newPrice);
  assert.deepEqual(await override(website.id, newPrice), changed);
  assert.deepEqual(await prisma.listingDetail.findMany({
    where: { id: { in: marketplaceDetails.map(detail => detail.id) } },
    orderBy: { channel: "asc" },
  }), marketplaceDetails);

  const checkout = {
    checkoutId: randomUUID(), buyerToken: randomUUID(), paidAmountMyr: newPrice,
    items: [{ sellerSku: website.sellerSku, quantity: 1 }],
  };
  await request("/orders/website", "POST", 400, { ...checkout, paidAmountMyr: website.basePriceMyr.toFixed(2) });
  const order = await request<{ id: string }>("/orders/website", "POST", 200, checkout);
  const cleared = await override(website.id, null);
  assert.equal(cleared.overridePriceMyr, null);
  assert.equal(cleared.confirmedPriceMyr, website.basePriceMyr.toFixed(2));
  const purchased = await prisma.orderItem.findFirstOrThrow({ where: { orderId: order.id } });
  assert.equal(purchased.unitPriceMyr.toFixed(2), newPrice);
  assert.equal(await prisma.pricingMarketplacePrice.count({ where: { listingDetailId: website.id } }), 0);
});

test("Shopee rechecks every detail and accepts exactly 7× but rejects a cent above", async () => {
  const listing = await prisma.listing.findFirstOrThrow({
    where: { channel: "SHOPEE_MY", listingKey: "CN/DAILY_PACK/1" },
    include: { variants: { orderBy: { basePriceMyr: "asc" } } },
  });
  const low = listing.variants[0];
  const high = listing.variants.at(-1)!;
  assert.notEqual(low.id, high.id);
  const cap = low.basePriceMyr.mul(7);
  assert.ok(high.basePriceMyr.lt(cap));
  const rejected = await request<{ code: string }>(pricePath(high.id), "PATCH", 409, {
    overridePriceMyr: cap.add("0.01").toFixed(2),
  });
  assert.equal(rejected.code, "SHOPEE_PRICE_RANGE");
  assert.equal(await prisma.pricingChange.count({ where: { listingId: listing.id } }), 0);
  assert.equal(await prisma.pricingMarketplacePrice.count({ where: { listingDetailId: high.id } }), 0);
  assert.deepEqual(await prisma.listingDetail.findUniqueOrThrow({ where: { id: high.id } }), high);

  const exact = await override(high.id, cap.toFixed(2));
  assert.equal(exact.syncState, "SYNCED");
  assert.equal(exact.confirmedPriceMyr, cap.toFixed(2));
  const synced = await prisma.pricingMarketplacePrice.findUniqueOrThrow({ where: { listingDetailId: high.id } });
  assert.equal(synced.channel, "SHOPEE_MY");
  assert.equal(synced.priceMyr.toFixed(2), cap.toFixed(2));

  const lower = await request<{ code: string }>(pricePath(low.id), "PATCH", 409, {
    overridePriceMyr: low.basePriceMyr.sub("0.01").toFixed(2),
  });
  assert.equal(lower.code, "SHOPEE_PRICE_RANGE");
  assert.deepEqual(await prisma.listingDetail.findUniqueOrThrow({ where: { id: low.id } }), low);
  assert.equal(await prisma.pricingChange.count({ where: { listingId: listing.id } }), 1);
  const cleared = await override(high.id, null);
  assert.equal(cleared.overridePriceMyr, null);
  assert.equal(cleared.confirmedPriceMyr, high.basePriceMyr.toFixed(2));
});

test("Lazada accepts a wider price range and retries the same revision after a mock timeout", async t => {
  const listing = await prisma.listing.findFirstOrThrow({
    where: { channel: "LAZADA_MY", listingKey: "CN/DAILY_PACK/1" },
    include: { variants: { orderBy: { basePriceMyr: "asc" } } },
  });
  const low = listing.variants[0];
  const high = listing.variants.at(-1)!;
  assert.notEqual(low.id, high.id);
  const wide = low.basePriceMyr.mul(10);
  const initial = await override(high.id, wide.toFixed(2));
  assert.equal(initial.channel, "LAZADA_MY");
  assert.equal(initial.syncState, "SYNCED");
  assert.equal(initial.confirmedPriceMyr, wide.toFixed(2));

  const mock = app!.get(LazadaPricingManager);
  const apply = mock.publish.bind(mock);
  let loseFirstResponse = true;
  t.mock.method(mock, "publish", async (update: PricingUpdate) => {
    await apply(update);
    if (loseFirstResponse) {
      loseFirstResponse = false;
      throw new Error("Simulated timeout after mock marketplace applied the update");
    }
  });

  const target = wide.add("1.00").toFixed(2);
  const failed = await override(high.id, target);
  assert.equal(failed.syncState, "FAILED");
  assert.equal(failed.confirmedPriceMyr, wide.toFixed(2));
  assert.equal(failed.desiredPriceMyr, target);
  assert.deepEqual(await request(pricePath(high.id), "GET", 200), failed);
  await request(pricePath(low.id), "PATCH", 409, {
    overridePriceMyr: low.basePriceMyr.add("1.00").toFixed(2),
  });
  const mockApplied = await prisma.pricingMarketplacePrice.findUniqueOrThrow({
    where: { listingDetailId: high.id },
  });
  assert.equal(mockApplied.revision, failed.revision);
  assert.equal(mockApplied.priceMyr.toFixed(2), target);

  const retried = await override(high.id, target);
  assert.equal(retried.syncState, "SYNCED");
  assert.equal(retried.revision, failed.revision);
  assert.equal(retried.confirmedPriceMyr, target);
  assert.equal(retried.syncError, null);
  assert.deepEqual(await override(high.id, target), retried);
  const confirmed = await prisma.pricingChange.findMany({
    where: { listingDetailId: high.id, state: "SYNCED" },
    orderBy: { revision: "asc" },
  });
  assert.deepEqual(confirmed.map(change => change.targetPriceMyr), [wide, new Prisma.Decimal(target)]);
  assert.equal(await prisma.pricingMarketplacePrice.count({ where: { listingDetailId: high.id } }), 1);
});
