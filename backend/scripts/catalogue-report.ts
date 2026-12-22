import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { ListingModule } from "../src/listing/listing.module";
import { ListingService } from "../src/listing/listing.service";
import { ProductService } from "../src/product/product.service";
import { defaultListingDetailPricing } from "../src/listing-detail/listing-detail.service";

async function main(): Promise<void> {
  const productService = new ProductService();
  const products = productService.parse(await productService.load());
  const app = await NestFactory.createApplicationContext(ListingModule, {
    logger: false,
    abortOnError: false,
  });

  try {
    const report = app.get(ListingService).createReport(products, {
      markupMultiplier: process.env.ESIM_MARKUP_MULTIPLIER ?? defaultListingDetailPricing.markupMultiplier,
      usdToMyrRate: process.env.ESIM_USD_TO_MYR_RATE ?? defaultListingDetailPricing.usdToMyrRate,
    });
    process.stdout.write(JSON.stringify(report, null, 2) + "\n");
  } finally {
    await app.close();
  }
}

void main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
