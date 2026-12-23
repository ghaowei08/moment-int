import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Prisma, type RefundUnit } from "@prisma/client";
import { LazadaRefundManager } from "../channels/lazada/lazada-refund.manager";
import { ShopeeRefundManager } from "../channels/shopee/shopee-refund.manager";
import { WebsiteRefundManager } from "../channels/website/website-refund.manager";
import { bodyObject } from "../helper/validation";
import { PrismaService } from "../database/prisma.service";
import type {
  RefundMarketplaceRequest,
  RefundRelease,
  RefundTarget,
  RefundWebsiteRequest,
} from "../interface/refund.interface";
import type { RefundManager } from "./refund.manager";

@Injectable()
export class RefundService {
  private readonly managers: ReadonlyMap<string, RefundManager>;

  constructor(
    private readonly prisma: PrismaService,
    private readonly website: WebsiteRefundManager,
    shopee: ShopeeRefundManager,
    lazada: LazadaRefundManager,
  ) {
    this.managers = new Map<string, RefundManager>([
      ["website", website],
      ["shopee", shopee],
      ["lazada", lazada],
    ]);
  }

  receiveRefund(
    channel: string,
    body: unknown,
    authorization: string | undefined,
  ) {
    const request = this.manager(channel).readRefund(body, authorization);
    if (!request) return { ignored: true };
    return request.channel === "WEBSITE"
      ? this.requestWebsiteRefund(request)
      : this.applyMarketplaceRefund(request);
  }

  async recordProviderCredit(refundId: string, input: unknown) {
    const value = bodyObject(input).providerCreditUsd;
    if (
      (typeof value !== "number" && typeof value !== "string") ||
      !/^\d+(?:\.\d{1,2})?$/.test(String(value))
    ) {
      throw new BadRequestException(
        "providerCreditUsd must be a nonnegative USD amount with at most two decimal places",
      );
    }
    const amount = new Prisma.Decimal(value);
    try {
      const refund = await this.prisma.refundUnit.update({
        where: { refundCaseId: refundId },
        data: { providerCreditUsd: amount },
      });
      return {
        id: refund.refundCaseId,
        unitId: refund.esimUnitId,
        state: refund.buyerRefundState,
        buyerPaidBackMyr: refund.buyerPaidBackMyr?.toFixed(2) ?? null,
        providerCreditUsd: refund.providerCreditUsd!.toFixed(2),
      };
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2025"
      ) {
        throw new NotFoundException("Refund not found");
      }
      throw error;
    }
  }

  private manager(channel: string): RefundManager {
    const manager = this.managers.get(channel);
    if (!manager) throw new BadRequestException("Unsupported refund channel");
    return manager;
  }

  private requestWebsiteRefund({
    orderId,
    deliveryCredentialHash,
    requestId,
    unitId,
  }: RefundWebsiteRequest) {
    return this.prisma.withTransaction(async (tx) => {
      const order = await tx.order.findFirst({
        where: { id: orderId, channel: "WEBSITE", deliveryCredentialHash },
        select: { id: true },
      });
      if (!order) throw new NotFoundException("Order not found");
      const refund = await this.findOrHoldRefund(tx, order.id, requestId, {
        unitId,
      });
      return {
        id: refund.refundCaseId,
        unitId,
        state: refund.buyerRefundState,
      };
    });
  }

  completeWebsiteRefund(refundId: string, input?: unknown) {
    const requestedAmount = this.website.readCompletionAmount(input);
    return this.prisma.withTransaction(async (tx) => {
      const refund = await tx.refundUnit.findFirst({
        where: {
          refundCaseId: refundId,
          refundCase: { order: { channel: "WEBSITE" } },
        },
        include: {
          esimUnit: {
            include: { orderItem: { select: { unitPriceMyr: true } } },
          },
        },
      });
      if (!refund) throw new NotFoundException("Refund not found");
      const unitPrice = refund.esimUnit.orderItem.unitPriceMyr;
      if (requestedAmount?.gt(unitPrice))
        throw new BadRequestException(
          "Buyer refund exceeds the eSIM's paid price",
        );
      return this.settleRefund(tx, refund, requestedAmount ?? unitPrice);
    });
  }

  rejectWebsiteRefund(refundId: string) {
    return this.releaseWebsiteRefund(refundId, "REJECTED");
  }

  withdrawWebsiteRefund(refundId: string, authorization: string | undefined) {
    return this.releaseWebsiteRefund(
      refundId,
      "WITHDRAWN",
      this.website.buyerCredential(authorization),
    );
  }

  private releaseWebsiteRefund(
    refundId: string,
    release: RefundRelease,
    deliveryCredentialHash?: string,
  ) {
    return this.prisma.withTransaction(async (tx) => {
      const refund = await tx.refundUnit.findFirst({
        where: {
          refundCaseId: refundId,
          refundCase: { order: { channel: "WEBSITE", deliveryCredentialHash } },
        },
      });
      if (!refund) throw new NotFoundException("Website refund not found");
      return this.releaseRefund(tx, refund, release);
    });
  }

  private applyMarketplaceRefund(command: RefundMarketplaceRequest) {
    return this.prisma.withTransaction(async (tx) => {
      const order = await tx.order.findUnique({
        where: {
          channel_externalOrderId: {
            channel: command.channel,
            externalOrderId: command.externalOrderId,
          },
        },
        select: { id: true },
      });
      if (!order) throw new NotFoundException("Order not found");
      const refund = await this.findOrHoldRefund(
        tx,
        order.id,
        command.requestId,
        {
          unitId: command.selectedUnitId,
          externalLineId: command.externalLineId,
        },
        command.release,
      );
      if (command.release)
        return this.releaseRefund(tx, refund, command.release);
      if (command.paidMyr !== undefined)
        return this.settleRefund(tx, refund, command.paidMyr);
      return this.refundReceipt(refund);
    });
  }

  private async findOrHoldRefund(
    tx: Prisma.TransactionClient,
    orderId: string,
    requestId: string,
    target: RefundTarget,
    release?: RefundRelease,
  ): Promise<RefundUnit> {
    const existing = await tx.refundUnit.findFirst({
      where: { refundCase: { orderId, requestId } },
      include: {
        esimUnit: {
          select: { orderItem: { select: { externalLineId: true } } },
        },
      },
    });
    if (existing) {
      if (
        (target.unitId && existing.esimUnitId !== target.unitId) ||
        (target.externalLineId &&
          existing.esimUnit.orderItem.externalLineId !== target.externalLineId)
      ) {
        throw new ConflictException(
          "Refund request ID has already been used for a different eSIM",
        );
      }
      return existing;
    }

    const candidates = await tx.esimUnit.findMany({
      where: {
        id: target.unitId,
        orderItem: { orderId, externalLineId: target.externalLineId },
      },
      select: { id: true, usageState: true, usageObservedAt: true },
      take: 2,
    });
    if (candidates.length === 0)
      throw new NotFoundException("eSIM not found in this order line");
    if (candidates.length > 1)
      throw new ConflictException(
        "Identify the exact eSIM before processing this partial refund",
      );

    const unit = candidates[0];
    if (!release) {
      const held = await tx.esimUnit.updateMany({
        where: { id: unit.id, qrAccessState: "OPEN" },
        data: { qrAccessState: "HELD" },
      });
      if (held.count !== 1)
        throw new ConflictException("eSIM already has a refund request");
    }

    return tx.refundUnit.create({
      data: {
        esimUnit: { connect: { id: unit.id } },
        refundCase: { create: { orderId, requestId } },
        buyerRefundState: release,
        usageStateAtRequest: unit.usageState,
        usageObservedAtRequest: unit.usageObservedAt,
      },
    });
  }

  private async releaseRefund(
    tx: Prisma.TransactionClient,
    refund: RefundUnit,
    release: RefundRelease,
  ) {
    if (refund.buyerRefundState !== "REQUESTED")
      return this.refundReceipt(refund);
    const resolved = await tx.refundUnit.update({
      where: { id: refund.id },
      data: { buyerRefundState: release },
    });
    await tx.esimUnit.updateMany({
      where: { id: refund.esimUnitId, qrAccessState: "HELD" },
      data: { qrAccessState: "OPEN" },
    });
    return this.refundReceipt(resolved);
  }

  private async settleRefund(
    tx: Prisma.TransactionClient,
    refund: RefundUnit,
    amount: Prisma.Decimal,
  ) {
    if (refund.buyerRefundState === "PAID") {
      if (!refund.buyerPaidBackMyr?.eq(amount)) {
        throw new ConflictException(
          "Paid refund amount conflicts with the recorded amount",
        );
      }
      return this.refundReceipt(refund);
    }
    if (refund.buyerRefundState !== "REQUESTED")
      throw new ConflictException("Refund request has already been closed");

    const settled = await tx.refundUnit.update({
      where: { id: refund.id },
      data: {
        buyerRefundState: "PAID",
        buyerPaidBackMyr: amount,
        buyerPaidBackAt: new Date(),
      },
    });
    const unit = await tx.esimUnit.update({
      where: { id: refund.esimUnitId },
      data: { qrAccessState: "REVOKED" },
      select: { id: true, idempotencyKey: true, procurementState: true },
    });
    const dispatched =
      unit.procurementState === "SUBMITTING" &&
      (await tx.mockProviderPurchase.findUnique({
        where: { idempotencyKey: unit.idempotencyKey },
        select: { id: true },
      }));
    if (
      unit.procurementState === "NEW" ||
      (unit.procurementState === "SUBMITTING" && !dispatched)
    ) {
      await tx.esimUnit.update({
        where: { id: unit.id },
        data: { procurementState: "CANCELED" },
      });
    }
    return this.refundReceipt(settled);
  }

  private refundReceipt(refund: RefundUnit) {
    return {
      id: refund.refundCaseId,
      unitId: refund.esimUnitId,
      state: refund.buyerRefundState,
      ...(refund.buyerRefundState === "PAID"
        ? {
            buyerPaidBackMyr: refund.buyerPaidBackMyr!.toFixed(2),
            providerCreditUsd: refund.providerCreditUsd?.toFixed(2) ?? null,
          }
        : {}),
    };
  }
}
