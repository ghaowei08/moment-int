import type { ListingDetail, ListingDetailPricedProduct } from "./listing-detail.interface";
import type { ProductType } from "./product.interface";

export interface ListingLimits {
  skuCap?: number;
  priceRatioCap?: bigint;
}

export interface ListingCandidate {
  bands: ListingDetailPricedProduct[][];
  allowanceGroups: number;
}

export interface ListingGroup {
  title: string;
  destinationKey: string;
  destination: string;
  type: ProductType;
  allowanceOptions: { key: string; label: string }[];
  dayOptions: number[];
  skuCount: number;
  priceMyr: { min: string; max: string; maxToMinRatio: string };
  variations: ListingDetail[];
}

export interface ListingPublicRecord {
  id: string;
  destinationKey: string;
  destination: string;
  productType: ProductType;
  fromPriceMyr: string;
  variationCount: number;
}

export interface ListingPublicPage {
  items: ListingPublicRecord[];
  page: number;
  pageSize: number;
  pageCount: number;
  total: number;
}

export interface ListingPublicDetail {
  id: string;
  destinationKey: string;
  destination: string;
  productType: ProductType;
  allowanceOptions: { key: string; label: string }[];
  variations: { id: string; allowanceKey: string; days: number; priceMyr: string }[];
}
