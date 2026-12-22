import {
  Body,
  Controller,
  Get,
  Header,
  Headers,
  HttpCode,
  Param,
  Post,
  UseGuards,
} from "@nestjs/common";
import { CheckoutGuard } from "../../libs/guard/checkout.guard";
import { bodyObject } from "../helper/validation";
import { OrdersService } from "./orders.service";

@Controller("orders")
export class OrderController {
  constructor(private readonly orders: OrdersService) {}

  @Post("website/checkout")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  checkout(@Body() input: unknown) {
    const { checkoutId, buyerToken, paidAmountMyr, items } = bodyObject(input);
    return this.orders.receiveOrder("website", {
      checkoutId,
      buyerToken,
      paidAmountMyr,
      items,
    });
  }

  @Post(":channel")
  @HttpCode(200)
  @UseGuards(CheckoutGuard)
  receiveOrder(@Param("channel") channel: string, @Body() body: unknown) {
    return this.orders.receiveOrder(channel, body);
  }

  @Get(":channel/:orderId")
  @Header("Cache-Control", "no-store")
  read(
    @Param("channel") channel: string,
    @Param("orderId") orderId: string,
    @Headers("authorization") auth: string | undefined,
  ) {
    return this.orders.readOrder(channel, orderId, auth);
  }

  @Get(":channel/:externalOrderId/delivery")
  @Header("Cache-Control", "no-store")
  readMarketplaceDelivery(
    @Param("channel") channel: string,
    @Param("externalOrderId") orderId: string,
    @Headers("authorization") auth: string | undefined,
  ) {
    return this.orders.readMarketplaceDelivery(channel, orderId, auth);
  }

  @Post(":channel/polling")
  @HttpCode(202)
  @UseGuards(CheckoutGuard)
  poll(@Param("channel") channel: string, @Body() body: unknown) {
    return this.orders.enqueuePolledOrder(channel, body);
  }
}
