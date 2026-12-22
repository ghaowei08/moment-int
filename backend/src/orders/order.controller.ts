import { Body, Controller, Get, Headers, HttpCode, Param, Post, UseGuards } from "@nestjs/common";
import { CheckoutGuard } from "../../libs/guard/checkout.guard";
import { OrdersService } from "./orders.service";

@Controller("orders")
export class OrderController {
  constructor(private readonly orders: OrdersService) {}

  @Post(":channel")
  @HttpCode(200)
  @UseGuards(CheckoutGuard)
  receiveOrder(@Param("channel") channel: string, @Body() body: unknown) {
    return this.orders.receiveOrder(channel, body);
  }

  @Get(":channel/:orderId")
  read(
    @Param("channel") channel: string,
    @Param("orderId") orderId: string,
    @Headers("authorization") auth: string | undefined,
  ) {
    return this.orders.readOrder(channel, orderId, auth);
  }

  @Post(":channel/polling")
  @HttpCode(202)
  @UseGuards(CheckoutGuard)
  poll(@Param("channel") channel: string, @Body() body: unknown) {
    return this.orders.enqueuePolledOrder(channel, body);
  }
}
