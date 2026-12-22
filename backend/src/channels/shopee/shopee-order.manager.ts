import { BadRequestException, Injectable, OnModuleDestroy } from "@nestjs/common";
import { bodyObject, requiredText } from "../../common/validation";
import type {
  OrdersManager, OrdersSource, OrdersStandardOrder,
} from "../../interface/orders.interface";
import { OrderPollingService } from "../../../libs/polling/order-polling.service";
import { entries, id, money, requireMyr } from "../../../libs/marketplace/marketplace.validation";

import { quantity, shopeeLineId } from "./shopee.validation";

@Injectable()
export class ShopeeOrderManager implements OrdersManager, OnModuleDestroy {
  readonly channel = "SHOPEE_MY";
  readonly polling = new OrderPollingService("Shopee");

  readOrder(raw: unknown, source: OrdersSource): OrdersStandardOrder | undefined {
    const body = bodyObject(raw);
    const orders = entries(bodyObject(bodyObject(body.orderDetail).response).order_list, "order_list");
    const requestedId = source === "notification"
      ? id(bodyObject(bodyObject(body.notification).data).order_sn, "order_sn")
      : null;
    const order = requestedId === null
      ? (orders.length === 1 ? orders[0] : undefined)
      : orders.find(entry => entry.order_sn === requestedId);
    if (!order) throw new BadRequestException("Expected a matching Shopee order detail for this input");
    const externalOrderId = id(order.order_sn, "order_sn");
    requireMyr(order.currency);
    if (typeof order.pay_time !== "number" || !Number.isSafeInteger(order.pay_time) || order.pay_time <= 0 ||
        !["READY_TO_SHIP", "PROCESSED", "SHIPPED", "COMPLETED"].includes(String(order.order_status))) {
      return undefined;
    }
    return {
      channel: this.channel, deliveryCredentialHash: null,
      externalOrderId,
      paidMyr: money(order.total_amount, "total_amount"),
      items: entries(order.item_list, "item_list").map(line => ({
        externalLineId: shopeeLineId(line),
        sellerSku: requiredText(line.model_sku, "model_sku"),
        quantity: quantity(line.model_quantity_purchased),
        unitPriceMyr: money(line.model_discounted_price, "model_discounted_price"),
      })),
    };
  }

  onModuleDestroy(): Promise<void> {
    return this.polling.stop();
  }
}
