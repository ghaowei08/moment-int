import type { ListingSummary } from "./listing.interface";

export interface ListingVariation {
  id: string;
  allowanceKey: string;
  days: number;
  priceMyr: string;
}

export interface ListingDetailData extends Pick<ListingSummary, "id" | "destinationKey" | "destination" | "productType"> {
  allowanceOptions: { key: string; label: string }[];
  variations: ListingVariation[];
}

export interface ListingDetailResult {
  requestKey: string;
  data: ListingDetailData | null;
  error: string | null;
  notFound: boolean;
}

export interface ListingDetailSelection {
  listingId: string;
  allowanceKey: string | null;
  days: number | null;
}

export interface ListingDetailContextValue {
  data: ListingDetailData | null;
  error: string | null;
  notFound: boolean;
  loading: boolean;
  days: number[];
  availableDays: ReadonlySet<number>;
  selectedAllowance: string | null;
  selectedDays: number | null;
  selectedVariation: ListingVariation | null;
  selectAllowance: (allowanceKey: string) => void;
  selectDays: (days: number) => void;
  retry: () => void;
}
