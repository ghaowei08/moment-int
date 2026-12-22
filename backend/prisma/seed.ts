import { Prisma, PrismaClient } from "@prisma/client";
import { ProductService } from "../src/product/product.service";
import { defaultListingDetailPricing, ListingDetailService } from "../src/listing-detail/listing-detail.service";
import { ListingService } from "../src/listing/listing.service";

export async function seedCatalogue(prisma: PrismaClient, input: unknown) {
  const products = new ProductService().parse(input);
  const report = new ListingService(new ListingDetailService()).createReport(products);
  const seedTime = new Date();
  const plans = report.channels.flatMap(channel => {
    const sequence = new Map<string, number>();
    return channel.listings.map(listing => {
      const group = listing.destinationKey + "/" + listing.type;
      const number = (sequence.get(group) ?? 0) + 1;
      sequence.set(group, number);
      return {
        channel: channel.channel,
        listingKey: group + "/" + number,
        listing,
      };
    });
  });

  return prisma.$transaction(async tx => {
    const existingProducts = new Set((await tx.product.findMany({
      select: { productCode: true },
    })).map(product => product.productCode));
    const productRows: Prisma.ProductCreateManyInput[] = products
      .filter(product => !existingProducts.has(product.code))
      .map(product => ({
        productCode: product.code,
        productName: product.name,
        destinationKey: product.destinationKey,
        countryCodes: product.countryCodes,
        productType: product.type,
        allowanceKey: product.allowance.key,
        usageDays: product.days,
        validityDays: product.validityDays,
        activationType: product.activationType,
        netCostUsd: new Prisma.Decimal(product.costUsdCents.toString()).div(100),
        ruleDescription: product.ruleDescription,
        syncedAt: seedTime,
      }));
    const insertedProducts = await tx.product.createMany({ data: productRows });

    const listingKey = (listing: { channel: string; listingKey: string }) =>
      listing.channel + "/" + listing.listingKey;
    const existingListings = await tx.listing.findMany({
      select: { id: true, channel: true, listingKey: true, title: true, state: true, externalListingId: true },
    });
    const existingListingsByKey = new Map(existingListings.map(listing => [listingKey(listing), listing]));
    const listingsByKey = new Map(existingListings.map(listing => [listingKey(listing), listing.id]));
    const missingListings: Prisma.ListingCreateManyInput[] = plans
      .filter(plan => !listingsByKey.has(listingKey(plan)))
      .map(({ channel, listingKey: key, listing }) => ({
        channel,
        listingKey: key,
        destinationKey: listing.destinationKey,
        productType: listing.type,
        title: listing.title,
        state: channel === "WEBSITE" ? "PUBLISHED" : "DRAFT",
      }));
    if (missingListings.length > 0) {
      const added = await tx.listing.createManyAndReturn({ data: missingListings });
      for (const listing of added) listingsByKey.set(listingKey(listing), listing.id);
    }

    const existingVariants = await tx.listingDetail.findMany({
      select: { channel: true, productCode: true, listingId: true, allowanceKey: true, usageDays: true },
    });
    const existingBySku = new Map(existingVariants.map(variation => [
      variation.channel + "/" + variation.productCode,
      variation,
    ]));
    const missingVariants: Prisma.ListingDetailCreateManyInput[] = [];

    for (const plan of plans) {
      const listingId = listingsByKey.get(listingKey(plan))!;
      for (const variation of plan.listing.variations) {
        const sellerSku = plan.channel + "/" + variation.productCode;
        const existing = existingBySku.get(sellerSku);
        if (existing) {
          if (existing.listingId !== listingId || existing.allowanceKey !== variation.allowanceKey ||
              existing.usageDays !== variation.days) {
            throw new Error("Seed would regroup an existing SKU. Review its mapping: " + sellerSku);
          }
          continue;
        }
        missingVariants.push({
          listingId,
          channel: plan.channel,
          productCode: variation.productCode,
          allowanceKey: variation.allowanceKey,
          usageDays: variation.days,
          sellerSku,
          basePriceMyr: variation.priceMyr,
          confirmedPriceMyr: plan.channel === "WEBSITE" ? variation.priceMyr : null,
          priceConfirmedAt: plan.channel === "WEBSITE" ? seedTime : null,
        });
      }
    }
    const insertedVariants = await tx.listingDetail.createMany({ data: missingVariants });

    for (const plan of plans) {
      if (plan.channel === "WEBSITE") continue;
      const existing = existingListingsByKey.get(listingKey(plan));
      if (existing?.state === "DRAFT" && existing.externalListingId === null && existing.title !== plan.listing.title) {
        await tx.listing.update({ where: { id: existing.id }, data: { title: plan.listing.title } });
      }
    }

    await tx.pricingConfig.upsert({
      where: { id: "default" },
      create: { id: "default", ...defaultListingDetailPricing },
      update: {},
    });

    return {
      providerProducts: products.length,
      channels: report.channels.map(({ channel, listingCount, skuCount }) => ({
        channel, listingCount, skuCount,
      })),
      inserted: {
        providerProducts: insertedProducts.count,
        listings: missingListings.length,
        variants: insertedVariants.count,
      },
    };
  }, { timeout: 30_000 });
}

async function main(): Promise<void> {
  const prisma = new PrismaClient();
  try {
    const result = await seedCatalogue(prisma, await new ProductService().load());
    process.stdout.write(JSON.stringify(result, null, 2) + "\n");
  } finally {
    await prisma.$disconnect();
  }
}

if (require.main === module) {
  void main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
