import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../database/prisma.service";
import type { ProfitPendingReason, ProfitUnitInput, ProfitView } from "../interface/profit.interface";
import type { SettlementView } from "../interface/settlement.interface";
import { SettlementService } from "../settlement/settlement.service";

const zero = new Prisma.Decimal(0);

export const profitUnitSelect = {
  id: true, procurementState: true, costUsdSnapshot: true, fxUsdToMyr: true,
  refunds: { select: { buyerRefundState: true, providerCreditUsd: true } },
} satisfies Prisma.EsimUnitSelect;

function toMyr(amountUsd: Prisma.Decimal, rate: Prisma.Decimal): Prisma.Decimal {
  return amountUsd.mul(rate).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
}

@Injectable()
export class ProfitService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settlement: SettlementService,
  ) {}

  async read(orderId: string): Promise<ProfitView> {
    return this.prisma.withTransaction(async tx => {
      const settlement = await this.settlement.read(orderId, tx);
      const units = await tx.esimUnit.findMany({
        where: { orderItem: { orderId } },
        orderBy: [{ orderItemId: "asc" }, { unitNo: "asc" }],
        select: profitUnitSelect,
      });
      return this.calculate(settlement, units);
    });
  }

  calculate(settlement: SettlementView, input: ProfitUnitInput[]): ProfitView {
    const pending = new Set<ProfitPendingReason>();
    if (settlement.netRevenueMyr === null) pending.add("CHANNEL_SETTLEMENT_PENDING");
    let purchaseCost = zero;
    let credited = zero;
    let unconfirmedProviderCreditCount = 0;

    const units = input.map(unit => {
      const fx = unit.fxUsdToMyr?.gt(0) ? unit.fxUsdToMyr : null;
      const noCharge = unit.procurementState === "FAILED" || unit.procurementState === "CANCELED";
      const costUsd = noCharge ? zero : unit.procurementState === "ISSUED" ? unit.costUsdSnapshot : null;
      let unitCost = null;
      if (noCharge) unitCost = zero;
      else if (costUsd?.gte(0) && fx) unitCost = toMyr(costUsd, fx);
      else pending.add(unit.procurementState === "ISSUED" ? "MISSING_PURCHASE_SNAPSHOT" : "PROCUREMENT_PENDING");
      if (unitCost !== null) purchaseCost = purchaseCost.add(unitCost);

      let creditUsd: Prisma.Decimal | null = null;
      for (const refund of unit.refunds) {
        if (refund.providerCreditUsd !== null) creditUsd = (creditUsd ?? zero).add(refund.providerCreditUsd);
        else if (refund.buyerRefundState === "REQUESTED" || refund.buyerRefundState === "PAID") unconfirmedProviderCreditCount++;
      }
      let unitCredit = null;
      if (creditUsd?.isZero()) unitCredit = zero;
      else if (creditUsd !== null && fx) unitCredit = toMyr(creditUsd, fx);
      else if (creditUsd !== null) pending.add("MISSING_PROVIDER_CREDIT_FX");
      if (unitCredit !== null) credited = credited.add(unitCredit);

      return {
        unitId: unit.id,
        procurementState: unit.procurementState,
        purchasedCostUsd: costUsd?.toFixed(2) ?? null,
        fxUsdToMyr: fx?.toString() ?? null,
        purchaseCostMyr: unitCost?.toFixed(2) ?? null,
        providerCreditUsd: creditUsd?.toFixed(2) ?? null,
        providerCreditMyr: unitCredit?.toFixed(2) ?? null,
      };
    });

    const profit = pending.size === 0 && settlement.netRevenueMyr !== null
      ? new Prisma.Decimal(settlement.netRevenueMyr).sub(purchaseCost).add(credited)
      : null;
    return {
      orderId: settlement.orderId,
      channel: settlement.channel,
      currency: "MYR",
      status: profit === null ? "PENDING" : "AVAILABLE",
      pendingReasons: [...pending],
      settlementPendingReason: settlement.pendingReason,
      revenueSource: settlement.source,
      netRevenueMyr: settlement.netRevenueMyr,
      purchaseCostMyr: pending.has("MISSING_PURCHASE_SNAPSHOT") || pending.has("PROCUREMENT_PENDING") ? null : purchaseCost.toFixed(2),
      providerCreditMyr: pending.has("MISSING_PROVIDER_CREDIT_FX") ? null : credited.toFixed(2),
      unconfirmedProviderCreditCount,
      profitMyr: profit?.toFixed(2) ?? null,
      units,
    };
  }
}
