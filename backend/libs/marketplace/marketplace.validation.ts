import { BadRequestException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { bodyObject, requiredText } from "../../src/helper/validation";
import type { OrdersMarketplacePayload } from "../../src/interface/orders.interface";

export function id(value: unknown, field: string): string {
  if (typeof value === "number" && Number.isSafeInteger(value) && value >= 0)
    return String(value);
  return requiredText(value, field);
}

export function entries(
  value: unknown,
  field: string,
): OrdersMarketplacePayload[] {
  if (!Array.isArray(value) || value.length === 0)
    throw new BadRequestException(field + " must be a nonempty array");
  return value.map(bodyObject);
}

export function money(value: unknown, field: string): Prisma.Decimal {
  if (
    (typeof value !== "number" && typeof value !== "string") ||
    !/^\d+(?:\.\d{1,2})?$/.test(String(value))
  ) {
    throw new BadRequestException(
      field +
        " must be a nonnegative MYR amount with at most two decimal places",
    );
  }
  return new Prisma.Decimal(value);
}

export function requireMyr(currency: unknown) {
  if (currency !== "MYR")
    throw new BadRequestException("The fixture must use MYR");
}
