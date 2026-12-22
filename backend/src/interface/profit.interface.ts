import type { BuyerRefundState, Channel, Prisma, ProcurementState, SettlementSource } from "@prisma/client";
import type { SettlementPendingReason } from "./settlement.interface";

export type ProfitPendingReason = "CHANNEL_SETTLEMENT_PENDING" | "PROCUREMENT_PENDING" |
  "MISSING_PURCHASE_SNAPSHOT" | "MISSING_PROVIDER_CREDIT_FX";

export interface ProfitUnitInput {
  id: string;
  procurementState: ProcurementState;
  costUsdSnapshot: Prisma.Decimal | null;
  fxUsdToMyr: Prisma.Decimal | null;
  refunds: { buyerRefundState: BuyerRefundState; providerCreditUsd: Prisma.Decimal | null }[];
}

export interface ProfitUnitView {
  unitId: string;
  procurementState: ProcurementState;
  purchasedCostUsd: string | null;
  fxUsdToMyr: string | null;
  purchaseCostMyr: string | null;
  providerCreditUsd: string | null;
  providerCreditMyr: string | null;
}

export interface ProfitView {
  orderId: string;
  channel: Channel;
  currency: "MYR";
  status: "PENDING" | "AVAILABLE";
  pendingReasons: ProfitPendingReason[];
  settlementPendingReason: SettlementPendingReason | null;
  revenueSource: SettlementSource;
  netRevenueMyr: string | null;
  purchaseCostMyr: string | null;
  providerCreditMyr: string | null;
  unconfirmedProviderCreditCount: number;
  profitMyr: string | null;
  units: ProfitUnitView[];
}
