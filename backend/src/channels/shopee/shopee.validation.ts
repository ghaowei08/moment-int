import { BadRequestException } from "@nestjs/common";
import { id } from "../../../libs/marketplace/marketplace.validation";
import type { OrdersMarketplacePayload } from "../../interface/orders.interface";

export function quantity(value: unknown): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1 || value > 100) {
    throw new BadRequestException("Invalid marketplace line quantity");
  }
  return value;
}

export function shopeeLineId(line: OrdersMarketplacePayload): string {
  return id(line.item_id, "item_id") + ":" + id(line.model_id, "model_id");
}
