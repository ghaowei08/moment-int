import type { Channel, Prisma } from "@prisma/client";

export type RefundRelease = "REJECTED" | "WITHDRAWN";

export interface RefundWebsiteRequest {
  channel: "WEBSITE";
  orderId: string;
  deliveryCredentialHash: string;
  requestId: string;
  unitId: string;
}

export interface RefundMarketplaceRequest {
  channel: Exclude<Channel, "WEBSITE">;
  externalOrderId: string;
  requestId: string;
  externalLineId: string;
  selectedUnitId?: string;
  paidMyr?: Prisma.Decimal;
  release?: RefundRelease;
}

export type RefundRequest = RefundWebsiteRequest | RefundMarketplaceRequest;

export interface RefundManager {
  readRefund(input: unknown, authorization: string | undefined): RefundRequest | undefined;
}

export interface RefundTarget {
  unitId?: string;
  externalLineId?: string;
}
