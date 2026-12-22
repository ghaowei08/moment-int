import type { Channel, Prisma, SettlementSource } from "@prisma/client";

export interface SettlementCoveredRefund {
  requestId: string;
  amountMyr: string;
}

export interface SettlementEvidence {
  source: SettlementSource;
  confirmed: boolean;
  sourceAmountMyr: Prisma.Decimal;
  coveredRefunds: SettlementCoveredRefund[];
  details: Prisma.InputJsonObject;
}

export interface SettlementManager {
  readEvidence(input: Record<string, unknown>, externalOrderId: string): SettlementEvidence;
}

export type SettlementOrder = Prisma.OrderGetPayload<{
  include: { settlement: true; refunds: { include: { unit: true } } };
}>;

export type SettlementPendingReason = "MISSING_EVIDENCE" | "SOURCE_PENDING" | "REFUND_COVERAGE_MISMATCH";

export interface SettlementView {
  orderId: string;
  channel: Channel;
  currency: "MYR";
  source: SettlementSource;
  status: "PENDING" | "CONFIRMED";
  pendingReason: SettlementPendingReason | null;
  buyerPaidMyr: string;
  buyerRefundMyr: string;
  includedRefundMyr: string | null;
  coveredRefunds: SettlementCoveredRefund[] | null;
  websiteFeeMyr: string | null;
  channelNetMyr: string | null;
  netRevenueMyr: string | null;
  revision: number | null;
  evidence: Prisma.JsonValue;
}
