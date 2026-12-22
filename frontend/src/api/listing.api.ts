import type { ListingPageData } from "../interface/listing.interface";
import type { ListingDetailData } from "../interface/listing-detail.interface";

export class ListingApiError extends Error {
  constructor(readonly status: number) {
    super(status === 404 ? "This plan is no longer available." : "The catalog is temporarily unavailable. Please try again.");
  }
}

async function requestListings<T>(path: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(path, { signal, headers: { Accept: "application/json" } });
  if (!response.ok || !response.headers.get("content-type")?.includes("application/json")) {
    throw new ListingApiError(response.status);
  }
  return response.json();
}

export function readListings(query: string, signal: AbortSignal): Promise<ListingPageData> {
  return requestListings(`/api/listings/plans?${query}`, signal);
}

export function readListingDetail(listingId: string, signal: AbortSignal): Promise<ListingDetailData> {
  return requestListings(`/api/listings/${encodeURIComponent(listingId)}`, signal);
}
