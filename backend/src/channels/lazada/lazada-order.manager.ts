import { BadRequestException, Injectable } from "@nestjs/common";
import {
  bodyObject,
  optionalPaymentTime,
  requiredText,
} from "../../helper/validation";
import type {
  OrdersSource,
  OrdersStandardOrder,
} from "../../interface/orders.interface";
import { OrderPollingService } from "../../../libs/polling/order-polling.service";
import {
  entries,
  id,
  money,
  requireMyr,
} from "../../../libs/marketplace/marketplace.validation";

import { lazadaData } from "./lazada.validation";
import { OrderManager } from "../../orders/order.manager";

@Injectable()
export class LazadaOrderManager extends OrderManager {
  readonly channel = "LAZADA_MY";
  override readonly polling = new OrderPollingService("Lazada");

  readOrder(
    raw: unknown,
    source: OrdersSource,
  ): OrdersStandardOrder | undefined {
    const body = bodyObject(raw);
    const notification = source === "notification" ? lazadaData(body, 0) : null;
    const pollOrder = notification ? null : bodyObject(body.order);
    const externalOrderId = notification
      ? id(notification.trade_order_id, "trade_order_id")
      : id(pollOrder?.order_id, "order_id");
    const status = (notification ?? pollOrder)?.order_status;
    const payment = bodyObject(body.payment);
    if (
      payment.confirmed !== true ||
      !["pending", "packed", "ready_to_ship", "shipped", "delivered"].includes(
        String(status),
      )
    ) {
      return undefined;
    }
    requireMyr(payment.currency);
    const orderItems = bodyObject(body.orderItems);
    if (orderItems.code !== "0")
      throw new BadRequestException(
        "The Lazada order items fixture must be successful",
      );
    const items = entries(orderItems.data, "order items").map((line) => {
      if (id(line.order_id, "order_id") !== externalOrderId) {
        throw new BadRequestException(
          "The Lazada items belong to a different order",
        );
      }
      requireMyr(line.currency);
      return {
        externalLineId: id(line.order_item_id, "order_item_id"),
        sellerSku: requiredText(line.sku, "sku"),
        quantity: 1,
        unitPriceMyr: money(line.paid_price, "paid_price"),
      };
    });
    if (notification) {
      const notifiedLine = id(
        notification.trade_order_line_id,
        "trade_order_line_id",
      );
      if (!items.some((item) => item.externalLineId === notifiedLine)) {
        throw new BadRequestException(
          "The notified Lazada line is missing from the order items",
        );
      }
    }
    return {
      channel: this.channel,
      deliveryCredentialHash: null,
      externalOrderId,
      items,
      paidMyr: money(payment.amountMyr, "payment.amountMyr"),
      paidAt: optionalPaymentTime(payment.paidAt, "payment.paidAt"),
    };
  }
}
