export interface ListingSummary {
  id: string;
  destinationKey: string;
  destination: string;
  productType: "DAILY_PACK" | "DATA_PACK";
  fromPriceMyr: string;
  variationCount: number;
}

export interface ListingPageData {
  items: ListingSummary[];
  page: number;
  pageSize: number;
  pageCount: number;
  total: number;
}

export interface ListingContextValue {
  data: ListingPageData | null;
  error: string | null;
  loading: boolean;
  selectPage: (page: number) => void;
  retry: () => void;
}

export interface ListingLoadResult {
  key: string;
  data: ListingPageData | null;
  error: string | null;
}
