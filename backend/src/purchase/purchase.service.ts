import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import type { EsimUsageState, Prisma } from "@prisma/client";
import { createHash } from "node:crypto";
import { PrismaService } from "../database/prisma.service";
import type { PurchaseProviderResult, PurchaseProviderUsage } from "../interface/purchase.interface";
import { PurchaseProviderService } from "./purchase-provider.service";

const usageProgression: EsimUsageState[] = ["UNKNOWN", "NOT_ACTIVATED", "INSTALLED", "ACTIVATED", "USAGE_RECORDED"];

@Injectable()
export class PurchaseService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PurchaseService.name);
  private timer?: NodeJS.Timeout;
  private running?: Promise<void>;
  private stopping = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly provider: PurchaseProviderService,
  ) {}

  onModuleInit(): void {
    this.timer = setInterval(() => this.schedulePendingPurchases(), 200);
  }

  schedulePendingPurchases(): void {
    if (this.stopping) return;
    this.running ??= this.tick()
      .catch(() => this.logger.warn("A purchase worker step failed and will be retried"))
      .finally(() => { this.running = undefined; });
  }

  async onModuleDestroy(): Promise<void> {
    this.stopping = true;
    clearInterval(this.timer);
    await this.running;
  }

  async receiveProviderWebhook(body: unknown): Promise<void> {
    const verified = this.provider.verifyWebhook(body);
    await this.handleProviderResult(verified);
    const usage = this.provider.readUsage(verified);
    if (usage.length === 0) return;
    await this.prisma.withTransaction(async tx => {
      for (const evidence of usage) await this.applyUsageEvidence(tx, evidence);
    });
  }

  private async applyUsageEvidence(tx: Prisma.TransactionClient, evidence: PurchaseProviderUsage) {
    const identity: Prisma.EsimUnitWhereInput = evidence.channelOrderNo ? {
      providerReference: evidence.channelOrderNo,
      AND: [
        { OR: [{ providerOrderNo: evidence.providerOrderNo }, { providerOrderNo: null }] },
        { OR: [{ iccid: evidence.iccid }, { iccid: null }] },
      ],
    } : { iccid: evidence.iccid };
    const previousStates = usageProgression.slice(0, usageProgression.indexOf(evidence.state));
    const sameStateTime = evidence.state === "NOT_ACTIVATED" ? { lt: evidence.observedAt } : { gt: evidence.observedAt };
    await tx.esimUnit.updateMany({
      where: {
        ...identity,
        procurementState: { in: ["SUBMITTING", "WAITING_PROVIDER", "ISSUED"] },
        OR: [
          { usageState: { in: previousStates } },
          { usageState: evidence.state, usageObservedAt: sameStateTime },
        ],
      },
      data: { usageState: evidence.state, usageObservedAt: evidence.observedAt },
    });
  }

  private async handleProviderResult(input: unknown): Promise<void> {
    const result = this.provider.readResult(input);
    if (!result) return;

    await this.prisma.withTransaction(async tx => {
      if (await this.applyProviderResult(tx, result)) return;
      const id = createHash("sha256").update(JSON.stringify(result)).digest("hex");
      await tx.purchaseProviderEvent.upsert({ where: { id }, create: { id, ...result }, update: {} });
    });
  }

  private async applyProviderResult(tx: Prisma.TransactionClient, result: PurchaseProviderResult): Promise<boolean> {
    const unit = await tx.esimUnit.findUnique({
      where: { idempotencyKey: result.idempotencyKey },
      select: { id: true, providerReference: true, providerOrderNo: true, procurementState: true },
    });
    if (!unit || unit.procurementState === "NEW") return false;
    if (unit.procurementState !== "SUBMITTING" && unit.procurementState !== "WAITING_PROVIDER") return true;
    if ((result.channelOrderNo && result.channelOrderNo !== unit.providerReference) ||
        (result.providerOrderNo && unit.providerOrderNo && result.providerOrderNo !== unit.providerOrderNo)) {
      this.logger.warn("Ignored a provider result with conflicting order references");
      return true;
    }

    await tx.esimUnit.update({
      where: { id: unit.id },
      data: result.code === "0000" ? {
        providerOrderNo: result.providerOrderNo,
        iccid: result.iccid,
        lpaPayload: result.lpaPayload,
        procurementState: "ISSUED",
        issuedAt: new Date(),
      } : {
        providerOrderNo: result.providerOrderNo ?? unit.providerOrderNo,
        providerErrorCode: result.code,
        providerErrorMessage: result.message,
        procurementState: "FAILED",
      },
    });
    return true;
  }

  private async applyQueuedResults(idempotencyKey: string): Promise<boolean> {
    return this.prisma.withTransaction(async tx => {
      const pending = await tx.purchaseProviderEvent.findMany({
        where: { idempotencyKey }, orderBy: [{ receivedAt: "asc" }, { id: "asc" }],
      });
      for (const event of pending) {
        if (await this.applyProviderResult(tx, event)) {
          await tx.purchaseProviderEvent.delete({ where: { id: event.id } });
        }
      }
      return (await tx.esimUnit.findUnique({ where: { idempotencyKey }, select: { procurementState: true } }))
        ?.procurementState !== "SUBMITTING";
    });
  }

  private async tick(): Promise<void> {
    // Pending mock events outlive the process and are handled separately from API acceptance.
    const events = await this.prisma.mockProviderPurchase.findMany({
      where: { processedAt: null, readyAt: { lte: new Date() } },
      orderBy: { id: "asc" },
      take: 25,
    });
    for (const event of events) {
      await this.handleProviderResult(this.provider.mockWebhook(event));
      await this.prisma.mockProviderPurchase.updateMany({
        where: { id: event.id, processedAt: null },
        data: { processedAt: new Date() },
      });
    }

    const pending = await this.prisma.esimUnit.findMany({
      where: {
        procurementState: { in: ["NEW", "SUBMITTING"] },
        qrAccessState: "OPEN",
      },
      include: { orderItem: { include: { variation: { include: { product: true } } } } },
      orderBy: { id: "asc" },
      take: 25,
    });
    if (pending.length === 0) return;

    const pricing = await this.prisma.pricingConfig.findUniqueOrThrow({ where: { id: "default" } });
    for (const unit of pending) {
      const claimed = await this.prisma.esimUnit.updateMany({
        where: { id: unit.id, procurementState: unit.procurementState, qrAccessState: "OPEN" },
        data: unit.procurementState === "NEW"
          ? {
            procurementState: "SUBMITTING",
            costUsdSnapshot: unit.orderItem.variation.product.netCostUsd,
            fxUsdToMyr: pricing.usdToMyrRate,
            submittedAt: new Date(),
          }
          : { procurementState: "SUBMITTING" },
      });
      if (!claimed.count) continue;
      if (await this.applyQueuedResults(unit.idempotencyKey)) continue;

      const providerOrderNo = await this.provider.submit({
        idempotencyKey: unit.idempotencyKey,
        channelOrderNo: unit.providerReference,
        productCode: unit.orderItem.productCodeSnapshot,
      });
      if (providerOrderNo === undefined) continue;

      await this.prisma.esimUnit.updateMany({
        where: { id: unit.id, procurementState: "SUBMITTING" },
        data: { providerOrderNo, procurementState: "WAITING_PROVIDER" },
      });
    }
  }
}
