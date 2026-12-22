import { BadRequestException } from "@nestjs/common";
import { bodyObject } from "../../helper/validation";
import type { OrdersMarketplacePayload } from "../../interface/orders.interface";

export function lazadaData(
  body: OrdersMarketplacePayload,
  type: number,
): OrdersMarketplacePayload {
  const notification = bodyObject(body.notification);
  if (notification.site !== "lazada_my" || notification.message_type !== type) {
    throw new BadRequestException("Unexpected Lazada MY notification type");
  }
  return bodyObject(notification.data);
}
