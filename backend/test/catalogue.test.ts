import assert from "node:assert/strict";
import { before, test } from "node:test";
import { ProductService } from "../src/product/product.service";
import { ListingDetailService } from "../src/listing-detail/listing-detail.service";
import { createListingReport } from "../src/listing/listing.service";

const productService = new ProductService();
const details = new ListingDetailService();
let products: ReturnType<ProductService["parse"]>;

before(async () => {
  products = productService.parse(await productService.load());
});

const cents = (value: string) => Number(value.replace(".", ""));

test("groups the full fixture without losing or inventing variations", () => {
  const report = createListingReport(details, products);
  assert.equal(report.providerSkuCount, 570);
  assert.deepEqual(report.channels.map(c => [c.channel, c.listingCount, c.skuCount]), [
    ["WEBSITE", 10, 570],
    ["SHOPEE_MY", 35, 570],
    ["LAZADA_MY", 11, 570],
  ]);

  const byCode = new Map(products.map(product => [product.code, product]));
  for (const channel of report.channels) {
    const codes = channel.listings.flatMap(listing => listing.variations.map(v => v.productCode));
    assert.deepEqual(codes.slice().sort(), [...byCode.keys()].sort());
    assert.equal(new Set(channel.listings.map(listing => listing.title)).size, channel.listingCount);

    for (const listing of channel.listings) {
      assert.equal(listing.skuCount, listing.variations.length);
      const options = new Set(listing.variations.map(v => v.allowanceKey + "/" + v.days));
      assert.equal(options.size, listing.skuCount);
      for (const variation of listing.variations) {
        const product = byCode.get(variation.productCode)!;
        assert.equal(listing.destinationKey, product.destinationKey);
        assert.equal(listing.type, product.type);
        assert.equal(variation.allowanceKey, product.allowance.key);
        assert.equal(variation.days, product.days);
        assert.equal(cents(variation.priceMyr), Number(product.costUsdCents * 6n));
        assert.ok(listing.allowanceOptions.some(option => option.key === variation.allowanceKey));
        assert.ok(listing.dayOptions.includes(variation.days));
      }

      const prices = listing.variations.map(variant => cents(variant.priceMyr));
      const min = Math.min(...prices);
      const max = Math.max(...prices);
      assert.equal(cents(listing.priceMyr.min), min);
      assert.equal(cents(listing.priceMyr.max), max);
      if (channel.channel === "SHOPEE_MY") {
        assert.ok(listing.skuCount <= 50);
        assert.ok(max <= min * 7);
      }
      if (channel.channel === "LAZADA_MY") assert.ok(listing.skuCount <= 60);
    }
  }
});

test("preserves Hong Kong and Macau's finite 100GB daily allowance", () => {
  const report = createListingReport(details, products);
  const lazada = report.channels.find(c => c.channel === "LAZADA_MY")!;
  const listings = lazada.listings.filter(l => l.destinationKey === "HK+MO" && l.type === "DAILY_PACK");
  assert.deepEqual(listings.map(l => l.skuCount), [60, 60]);
  assert.ok(listings.every(listing => listing.title.startsWith("Hong Kong & Macau Daily Pass · ")));
  for (const listing of listings) {
    assert.deepEqual(listing.allowanceOptions.map(o => o.key), [
      "1GB_PER_DAY", "2GB_PER_DAY", "3GB_PER_DAY", "100GB_PER_DAY",
    ]);
  }
});

test("generates the same report regardless of catalogue input order", () => {
  const original = createListingReport(details, products);
  assert.deepEqual(createListingReport(details, [...products].reverse()), original);
});

test("splits Shopee at over 7× on rounded MYR prices", () => {
  const template = products.find(p => p.type === "DATA_PACK")!;
  const first = { ...template, code: "first", days: 1, costUsdCents: 100n };
  const second = { ...template, code: "second", days: 2, costUsdCents: 700n };
  const pricing = { markupMultiplier: "1", usdToMyrRate: "1" };
  assert.equal(createListingReport(details, [first, second], pricing).channels[1].listingCount, 1);
  const moreExpensive = { ...second, costUsdCents: 701n };
  assert.equal(createListingReport(details, [first, moreExpensive], pricing).channels[1].listingCount, 2);
});

test("reports conflicting provider products instead of silently picking one", () => {
  const product = {
    productCode: "first",
    productName: "Sample daily pass",
    validityPeriod: 60,
    activeType: "AUTO_ACTIVATE",
    productType: "DAILY_PACK",
    usagePeriod: 1,
    countryCodeList: ["TH"],
    netPrice: 2,
    highSpeed: "1GB",
  };
  assert.throws(() => productService.parse({
    code: "0000",
    data: { total: 2, list: [product, { ...product, productCode: "second" }] },
  }), /same variation/);
});
