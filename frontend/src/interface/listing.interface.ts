export interface ListingSummary {
  id: string;
  destinationKey: string;
  destination: string;
  productType: "DAILY_PACK" | "DATA_PACK";
  fromPriceMyr: string;
  variationCount: number;
}

export interface ListingPageData {
  items: WebsitePlan[];
  options: PlanFilterOptions;
  page: number;
  pageSize: number;
  pageCount: number;
  total: number;
}

export interface WebsitePlan extends Pick<ListingSummary, "id" | "destination" | "productType"> {
  listingId: string;
  allowanceKey: string;
  allowanceLabel: string;
  days: number;
  priceMyr: string;
}

export const planFilterKeys = ["country", "type", "allowance", "days"] as const;
export const plansPerPage = 12;
export type PlanFilterKey = typeof planFilterKeys[number];

export interface PlanFilterOptions {
  countries: { key: string; label: string }[];
  types: ListingSummary["productType"][];
  allowances: { key: string; label: string }[];
  days: number[];
}

export interface ListingContextValue {
  data: ListingPageData | null;
  error: string | null;
  loading: boolean;
  options: PlanFilterOptions | undefined;
  search: string;
  selectFilter: (key: PlanFilterKey, value: string) => void;
  clearFilters: () => void;
  selectPage: (page: number) => void;
  retry: () => void;
}

export interface ListingLoadResult {
  key: string;
  data: ListingPageData | null;
  error: string | null;
}
