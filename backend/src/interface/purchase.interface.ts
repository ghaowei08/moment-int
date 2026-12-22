import type { EsimUsageState } from "@prisma/client";

export interface PurchaseProviderOrder {
  idempotencyKey: string;
  channelOrderNo: string;
  productCode: string;
}

export interface PurchaseProviderResult {
  idempotencyKey: string;
  channelOrderNo: string | null;
  providerOrderNo: string | null;
  code: string;
  message: string | null;
  iccid: string | null;
  lpaPayload: string | null;
}

export interface PurchaseProviderUsage {
  iccid: string;
  channelOrderNo: string | null;
  providerOrderNo: string | null;
  state: Exclude<EsimUsageState, "UNKNOWN">;
  observedAt: Date;
}

export type ProviderLookupReview = "NOT_FOUND" | "CONFLICTING_IDENTITY" | "NOT_DELIVERABLE" | "LOOKUP_UNAVAILABLE";

export interface LookupUnit {
  idempotencyKey: string;
  providerReference: string;
  providerOrderNo: string | null;
  orderItem: { productCodeSnapshot: string };
}

export type WebhookEvent = {
  result?: PurchaseProviderResult;
  usage: PurchaseProviderUsage[];
};

export type StoredWebhookEvent = {
  result?: PurchaseProviderResult;
  usage: (Omit<PurchaseProviderUsage, "observedAt"> & { observedAt: string })[];
};
