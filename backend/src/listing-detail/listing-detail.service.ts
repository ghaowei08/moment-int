import { Injectable } from "@nestjs/common";
import { positiveDecimalUnits } from "../helper/validation";
import type {
  ListingDetail,
  ListingDetailPricedProduct,
  ListingDetailPricing,
} from "../interface/listing-detail.interface";
import type { ProductRecord } from "../interface/product.interface";

export const defaultListingDetailPricing: ListingDetailPricing = {
  markupMultiplier: "1.5",
  usdToMyrRate: "4.00",
};

export function formatDecimalUnits(value: bigint, places: number): string {
  const unit = 10n ** BigInt(places);
  return (
    (value / unit).toString() +
    "." +
    (value % unit).toString().padStart(places, "0")
  );
}

@Injectable()
export class ListingDetailService {
  priceProducts(
    products: readonly ProductRecord[],
    pricing: ListingDetailPricing,
  ): ListingDetailPricedProduct[] {
    const multiplier = positiveDecimalUnits(
      pricing.markupMultiplier,
      6,
      "markupMultiplier",
    );
    const rate = positiveDecimalUnits(pricing.usdToMyrRate, 6, "usdToMyrRate");
    const scale = 1_000_000_000_000n;

    return products.map((product) => {
      const priceCents =
        (product.costUsdCents * multiplier * rate + scale / 2n) / scale;
      if (priceCents < 1n) {
        throw new Error(product.code + " rounds to a zero MYR selling price");
      }
      return { ...product, priceCents };
    });
  }

  createDetail(row: ListingDetailPricedProduct): ListingDetail {
    return {
      productCode: row.code,
      allowanceKey: row.allowance.key,
      days: row.days,
      priceMyr: formatDecimalUnits(row.priceCents, 2),
    };
  }
}
