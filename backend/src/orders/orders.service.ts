import { BadRequestException, ConflictException, Injectable, NotFoundException, OnModuleInit } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import type { Channel } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { AuthService } from "../auth/auth.service";
import { PrismaService } from "../database/prisma.service";
import type {
  OrdersManager, OrdersSource, OrdersStandardOrder,
} from "../interface/orders.interface";
import { LazadaOrderManager } from "../channels/lazada/lazada-order.manager";
import { ShopeeOrderManager } from "../channels/shopee/shopee-order.manager";
import { WebsiteOrderManager } from "../channels/website/website-order.manager";
import { PurchaseService } from "../purchase/purchase.service";

const providerPrefixes: Record<Channel, string> = { WEBSITE: "WEB", SHOPEE_MY: "SHP", LAZADA_MY: "LZD" };

@Injectable()
export class OrdersService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auth: AuthService,
    private readonly website: WebsiteOrderManager,
    private readonly shopee: ShopeeOrderManager,
    private readonly lazada: LazadaOrderManager,
    private readonly purchase: PurchaseService,
  ) {}

  onModuleInit(): void {
    this.shopee.polling.start(body => this.receiveOrder("shopee", body, "polling"));
    this.lazada.polling.start(body => this.receiveOrder("lazada", body, "polling"));
  }

  async receiveOrder(channel: string, body: unknown, source: OrdersSource = "notification") {
    const manager = this.orderManager(channel);
    const result = manager.readOrder(body, source);
    return result ? this.place(result) : { ignored: true };
  }

  private orderManager(channel: string): OrdersManager {
    return channel === "website" ? this.website : this.marketplaceOrderManager(channel);
  }

  private marketplaceOrderManager(channel: string): ShopeeOrderManager | LazadaOrderManager {
    switch (channel) {
      case "shopee": return this.shopee;
      case "lazada": return this.lazada;
      default: throw new BadRequestException("Expected Shopee or Lazada as the channel");
    }
  }

  enqueuePolledOrder(channel: string, body: unknown) {
    this.marketplaceOrderManager(channel).polling.enqueue(body);
    return { queued: true };
  }

  readOrder(channel: string, orderId: string, authorization: string | undefined) {
    if (channel === "website") {
      return this.read({
        id: orderId, channel: "WEBSITE", deliveryCredentialHash: this.website.buyerCredential(authorization),
      });
    }
    const manager = this.marketplaceOrderManager(channel);
    this.auth.requireCheckoutToken(authorization);
    return this.read({ id: orderId, channel: manager.channel });
  }

  private async place(order: OrdersStandardOrder) {
    const { channel, externalOrderId, paidMyr, deliveryCredentialHash } = order;
    const items = [...order.items].sort((a, b) => a.externalLineId.localeCompare(b.externalLineId, "en"));
    if (new Set(items.map(item => item.externalLineId)).size !== items.length) {
      throw new BadRequestException("Order line IDs must be unique");
    }
    const checkoutSnapshot = JSON.stringify({
      items: channel === "WEBSITE"
        ? items.map(({ sellerSku, quantity }) => ({ sellerSku, quantity }))
        : items.map(item => ({ ...item, unitPriceMyr: item.unitPriceMyr!.toFixed(2) })),
      paidMyr: paidMyr.toFixed(2),
    });
    const receipt = await this.prisma.withTransaction(async tx => {
      const existing = await tx.order.findUnique({ where: { channel_externalOrderId: { channel, externalOrderId } } });
      if (existing) {
        if (existing.checkoutSnapshot !== checkoutSnapshot || existing.deliveryCredentialHash !== deliveryCredentialHash) {
          throw new ConflictException("Order ID has already been used with different order details");
        }
        return { id: existing.id, replay: true };
      }

      const variants = await tx.listingDetail.findMany({
        where: {
          sellerSku: { in: items.map(item => item.sellerSku) },
          channel,
          isActive: true,
          product: { isOnSale: true, activationType: "AUTO_ACTIVATE" },
          listing: { state: channel === "WEBSITE" ? "PUBLISHED" : { not: "ARCHIVED" } },
        },
        include: { product: true },
      });
      const bySku = new Map(variants.map(variant => [variant.sellerSku, variant]));
      const lines = items.map(item => {
        const variant = bySku.get(item.sellerSku);
        const unitPriceMyr = channel === "WEBSITE" ? variant?.confirmedPriceMyr : item.unitPriceMyr;
        if (!variant || !unitPriceMyr) throw new BadRequestException("Unavailable channel SKU: " + item.sellerSku);
        return {
          externalLineId: item.externalLineId,
          variationId: variant.id,
          productCodeSnapshot: variant.productCode,
          productNameSnapshot: variant.product.productName,
          sellerSkuSnapshot: item.sellerSku,
          quantity: item.quantity,
          unitPriceMyr,
          linePaidMyr: unitPriceMyr.mul(item.quantity),
          units: {
            create: Array.from({ length: item.quantity }, (_, index) => {
              const key = randomUUID();
              return { unitNo: index + 1, idempotencyKey: key, providerReference: providerPrefixes[channel] + "-" + key };
            }),
          },
        };
      });
      if (channel === "WEBSITE") {
        const expectedTotal = lines.reduce((sum, line) => sum.add(line.linePaidMyr), new Prisma.Decimal(0));
        if (!expectedTotal.eq(paidMyr)) throw new BadRequestException("Amount does not match the confirmed SKU prices");
      }

      const order = await tx.order.create({
        data: { channel, externalOrderId, checkoutSnapshot, deliveryCredentialHash,
          buyerPaidMyr: paidMyr, items: { create: lines } },
        select: { id: true },
      });
      return { id: order.id, replay: false };
    });
    if (!receipt.replay) this.purchase.schedulePendingPurchases();
    return receipt;
  }

  private async read(where: Prisma.OrderWhereInput) {
    const order = await this.prisma.order.findFirst({
      where,
      include: { items: { orderBy: { externalLineId: "asc" }, include: { units: { orderBy: { unitNo: "asc" } } } } },
    });
    if (!order) throw new NotFoundException("Order not found");

    const website = order.channel === "WEBSITE";
    return {
      id: order.id,
      ...(website ? { checkoutId: order.externalOrderId } : { channel: order.channel, externalOrderId: order.externalOrderId }),
      paidAmountMyr: order.buyerPaidMyr.toFixed(2),
      items: order.items.map(item => ({
        ...(website ? {} : { externalLineId: item.externalLineId }),
        sellerSku: item.sellerSkuSnapshot,
        productCode: item.productCodeSnapshot,
        quantity: item.quantity,
        unitPriceMyr: item.unitPriceMyr.toFixed(2),
        units: item.units.map(unit => ({
          id: unit.id,
          unitNo: unit.unitNo,
          procurementState: unit.procurementState,
          qrAccessState: unit.qrAccessState,
          ...(unit.procurementState === "ISSUED" && unit.qrAccessState === "OPEN" ? { lpa: unit.lpaPayload } : {}),
        })),
      })),
    };
  }
}
