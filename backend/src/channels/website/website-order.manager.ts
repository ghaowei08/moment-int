import { BadRequestException, Injectable } from "@nestjs/common";
import { AuthService } from "../../auth/auth.service";
import { bodyObject, positiveDecimalUnits, requiredText } from "../../common/validation";
import { Prisma } from "@prisma/client";
import type { OrdersManager, OrdersStandardOrder } from "../../interface/orders.interface";

function parseCheckout(input: unknown) {
  const body = bodyObject(input);
  const checkoutId = requiredText(body.checkoutId, "checkoutId");
  const buyerToken = requiredText(body.buyerToken, "buyerToken", 24);
  if (/\s/.test(buyerToken)) throw new BadRequestException("buyerToken must not contain whitespace");
  let paidCents: bigint;
  try {
    paidCents = positiveDecimalUnits(body.paidAmountMyr, 2, "paidAmountMyr");
  } catch (error) {
    throw new BadRequestException((error as Error).message);
  }

  if (!Array.isArray(body.items) || body.items.length === 0) {
    throw new BadRequestException("items must contain at least one SKU");
  }
  const items = body.items.map((raw: unknown) => {
    const item = bodyObject(raw);
    const sellerSku = requiredText(item.sellerSku, "sellerSku");
    if (typeof item.quantity !== "number" || !Number.isSafeInteger(item.quantity) ||
        item.quantity < 1 || item.quantity > 100) {
      throw new BadRequestException("quantity must be an integer from 1 to 100");
    }
    return { sellerSku, quantity: item.quantity };
  }).sort((a, b) => a.sellerSku.localeCompare(b.sellerSku, "en"));
  if (new Set(items.map(item => item.sellerSku)).size !== items.length) {
    throw new BadRequestException("Each sellerSku must occur on a single order line");
  }
  return { checkoutId, buyerToken, paidCents, items };
}

@Injectable()
export class WebsiteOrderManager implements OrdersManager {
  constructor(private readonly auth: AuthService) {}

  buyerCredential(authorization: string | undefined): string {
    return this.auth.buyerCredential(authorization);
  }

  readOrder(body: unknown): OrdersStandardOrder {
    const { checkoutId, buyerToken, paidCents, items } = parseCheckout(body);
    return {
      channel: "WEBSITE",
      externalOrderId: checkoutId,
      deliveryCredentialHash: this.auth.credentialHash(buyerToken),
      paidMyr: new Prisma.Decimal(paidCents.toString()).div(100),
      items: items.map(item => ({ ...item, externalLineId: item.sellerSku })),
    };
  }
}
