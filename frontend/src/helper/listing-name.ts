import type { ListingSummary } from "../interface/listing.interface";

export function listingName({ destination, productType }: Pick<ListingSummary, "destination" | "productType">): string {
  const plan = productType === "DAILY_PACK" ? "Daily Pass" : "Data Plan";
  return `${destination} ${plan}`;
}
