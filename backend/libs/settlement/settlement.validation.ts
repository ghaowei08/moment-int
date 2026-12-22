import { BadRequestException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { bodyObject, requiredText } from "../../src/helper/validation";

export function settlementAmount(
  value: unknown,
  field: string,
  signed = false,
): Prisma.Decimal {
  const pattern = signed ? /^-?\d+(?:\.\d{1,2})?$/ : /^\d+(?:\.\d{1,2})?$/;
  if (
    (typeof value !== "number" && typeof value !== "string") ||
    !pattern.test(String(value)) ||
    !Number.isFinite(Number(value))
  ) {
    throw new BadRequestException(
      field + " must be a valid MYR amount with at most two decimal places",
    );
  }
  return new Prisma.Decimal(value);
}

export function settlementConfirmed(value: unknown): boolean {
  if (typeof value !== "boolean")
    throw new BadRequestException("confirmed must be a boolean");
  return value;
}

export function settlementCoveredRefunds(
  value: unknown,
): Map<string, Prisma.Decimal> {
  if (!Array.isArray(value))
    throw new BadRequestException("Expected a list of covered buyer refunds");
  const refunds = new Map<string, Prisma.Decimal>();
  for (const raw of value) {
    const entry = bodyObject(raw);
    const requestId = requiredText(entry.requestId, "requestId");
    if (refunds.has(requestId))
      throw new BadRequestException("Duplicate settlement refund reference");
    refunds.set(requestId, settlementAmount(entry.amountMyr, "amountMyr"));
  }
  return refunds;
}

export function settlementRefundList(covered: Map<string, Prisma.Decimal>) {
  return [...covered.keys()]
    .sort()
    .map((requestId) => ({
      requestId,
      amountMyr: covered.get(requestId)!.toFixed(2),
    }));
}
