import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  Prisma,
  type Channel,
  type SettlementSnapshot,
  type SettlementSource,
} from "@prisma/client";
import { createHash } from "node:crypto";
import { requireMyr } from "../../libs/marketplace/marketplace.validation";
import {
  settlementCoveredRefunds,
  settlementRefundList,
} from "../../libs/settlement/settlement.validation";
import { LazadaSettlementManager } from "../channels/lazada/lazada-settlement.manager";
import { ShopeeSettlementManager } from "../channels/shopee/shopee-settlement.manager";
import { WebsiteSettlementManager } from "../channels/website/website-settlement.manager";
import { bodyObject } from "../helper/validation";
import { PrismaService } from "../database/prisma.service";
import type {
  SettlementManager,
  SettlementOrder,
  SettlementPendingReason,
  SettlementView,
} from "../interface/settlement.interface";

const sources: Record<Channel, SettlementSource> = {
  WEBSITE: "WEBSITE_PAYMENT",
  SHOPEE_MY: "SHOPEE_ESCROW",
  LAZADA_MY: "LAZADA_FINANCE",
};
const zero = new Prisma.Decimal(0);

@Injectable()
export class SettlementService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly website: WebsiteSettlementManager,
    private readonly shopee: ShopeeSettlementManager,
    private readonly lazada: LazadaSettlementManager,
  ) {}

  async read(orderId: string, tx: Prisma.TransactionClient = this.prisma) {
    return this.view(await this.loadOrder(tx, orderId));
  }

  async record(orderId: string, body: unknown) {
    const input = bodyObject(body);
    requireMyr(input.currency);
    const revision = input.revision;
    if (
      typeof revision !== "number" ||
      !Number.isInteger(revision) ||
      revision < 1 ||
      revision > 2_147_483_647
    ) {
      throw new BadRequestException("Expected a positive settlement revision");
    }

    return this.prisma.withTransaction(async (tx) => {
      const order = await this.loadOrder(tx, orderId);
      const received = this.manager(order.channel).readEvidence(
        input,
        order.externalOrderId,
      );
      const data = {
        source: received.source,
        revision,
        confirmed: received.confirmed,
        sourceAmountMyr: received.sourceAmountMyr,
        coveredRefunds: received.coveredRefunds.map(
          ({ requestId, amountMyr }) => ({ requestId, amountMyr }),
        ),
        evidence: received.details,
      };
      const evidenceKey = createHash("sha256")
        .update(JSON.stringify(data))
        .digest("hex");
      const existing = order.settlement;
      if (existing && existing.revision >= revision) {
        if (
          existing.revision === revision &&
          existing.evidenceKey === evidenceKey
        )
          return this.view(order);
        throw new ConflictException(
          "Settlement revision is stale or has different evidence",
        );
      }
      const snapshot = await tx.settlementSnapshot.upsert({
        where: { orderId },
        create: { orderId, ...data, evidenceKey },
        update: { ...data, evidenceKey, recordedAt: new Date() },
      });
      return this.view(order, snapshot);
    });
  }

  private async loadOrder(
    tx: Prisma.TransactionClient,
    id: string,
  ): Promise<SettlementOrder> {
    const order = await tx.order.findUnique({
      where: { id },
      include: { settlement: true, refunds: { include: { unit: true } } },
    });
    if (!order) throw new NotFoundException("Order not found");
    return order;
  }

  private manager(channel: Channel): SettlementManager {
    switch (channel) {
      case "WEBSITE":
        return this.website;
      case "SHOPEE_MY":
        return this.shopee;
      case "LAZADA_MY":
        return this.lazada;
    }
  }

  view(
    order: SettlementOrder,
    snapshot: SettlementSnapshot | null = order.settlement,
  ): SettlementView {
    const refunds = new Map<string, Prisma.Decimal>();
    for (const { requestId, unit } of order.refunds) {
      if (unit?.buyerRefundState === "PAID" && unit.buyerPaidBackMyr !== null)
        refunds.set(requestId, unit.buyerPaidBackMyr);
    }
    const buyerRefundMyr = [...refunds.values()].reduce(
      (sum, amount) => sum.add(amount),
      zero,
    );
    const website = order.channel === "WEBSITE";
    const websiteFeeMyr = website ? (snapshot?.sourceAmountMyr ?? zero) : null;
    const covered = website
      ? refunds
      : snapshot && settlementCoveredRefunds(snapshot.coveredRefunds);
    const includedRefundMyr =
      covered &&
      [...covered.values()].reduce((sum, amount) => sum.add(amount), zero);
    const reconciled =
      covered?.size === refunds.size &&
      [...refunds].every(([id, amount]) => covered.get(id)?.eq(amount));
    const channelNetMyr =
      websiteFeeMyr !== null
        ? order.buyerPaidMyr.sub(buyerRefundMyr).sub(websiteFeeMyr)
        : (snapshot?.sourceAmountMyr ?? null);

    let pendingReason: SettlementPendingReason | null = null;
    if (!website) {
      if (!snapshot) pendingReason = "MISSING_EVIDENCE";
      else if (!snapshot.confirmed) pendingReason = "SOURCE_PENDING";
      else if (!reconciled) pendingReason = "REFUND_COVERAGE_MISMATCH";
    }
    return {
      orderId: order.id,
      channel: order.channel,
      currency: "MYR",
      source: sources[order.channel],
      status: pendingReason ? "PENDING" : "CONFIRMED",
      pendingReason,
      buyerPaidMyr: order.buyerPaidMyr.toFixed(2),
      buyerRefundMyr: buyerRefundMyr.toFixed(2),
      includedRefundMyr: includedRefundMyr?.toFixed(2) ?? null,
      coveredRefunds: covered ? settlementRefundList(covered) : null,
      websiteFeeMyr: websiteFeeMyr?.toFixed(2) ?? null,
      channelNetMyr: channelNetMyr?.toFixed(2) ?? null,
      netRevenueMyr: pendingReason ? null : (channelNetMyr?.toFixed(2) ?? null),
      revision: snapshot?.revision ?? null,
      evidence: snapshot?.evidence ?? null,
    };
  }
}
