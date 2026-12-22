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
