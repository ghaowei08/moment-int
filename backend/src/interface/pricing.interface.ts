import type { Channel, Prisma, PricingSyncState } from "@prisma/client";

export interface PricingDetailView {
  listingDetailId: string;
  listingId: string;
  channel: Channel;
  basePriceMyr: string;
  overridePriceMyr: string | null;
  desiredPriceMyr: string;
  confirmedPriceMyr: string | null;
  revision: number;
  syncState: PricingSyncState | "UNSYNCED";
  syncError: string | null;
}

export interface PricingUpdate {
  listingDetailId: string;
  revision: number;
  targetPriceMyr: Prisma.Decimal;
}

export interface PricingPendingUpdate extends PricingUpdate {
  id: string;
  channel: Exclude<Channel, "WEBSITE">;
}
