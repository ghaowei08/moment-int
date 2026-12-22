import type { ProductRecord } from "./product.interface";

export interface ListingDetailPricing {
  markupMultiplier: string;
  usdToMyrRate: string;
}

export interface ListingDetailPricedProduct extends ProductRecord {
  priceCents: bigint;
}

export interface ListingDetail {
  productCode: string;
  allowanceKey: string;
  days: number;
  priceMyr: string;
}
