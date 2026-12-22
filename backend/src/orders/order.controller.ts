import { Body, Controller, Get, Headers, HttpCode, Param, Post, UseGuards } from "@nestjs/common";
import {
  ApiAcceptedResponse, ApiBadRequestResponse, ApiBearerAuth, ApiBody, ApiConflictResponse, ApiNotFoundResponse,
  ApiOkResponse, ApiOperation, ApiParam, ApiTags, ApiUnauthorizedResponse,
} from "@nestjs/swagger";
import { CheckoutGuard } from "../../libs/guard/checkout.guard";
import {
  ignoredReceipt, marketplaceOrder, orderReceipt, websiteOrder,
} from "../openapi/api.schemas";
import { marketplaceChannels, orderIntakeBody, polledOrderBody } from "../openapi/marketplace.schemas";
import { buyerBearer, checkoutBearer } from "../openapi/swagger";
import { OrdersService } from "./orders.service";

const orderChannels = ["website", ...marketplaceChannels];

@Controller("orders")
@ApiTags("Orders")
@ApiUnauthorizedResponse({ description: "Missing or invalid bearer credential." })
export class OrderController {
  constructor(private readonly orders: OrdersService) {}

  @Post(":channel")
  @HttpCode(200)
  @UseGuards(CheckoutGuard)
  @ApiBearerAuth(checkoutBearer)
  @ApiOperation({ summary: "Receive an order for any sales channel" })
  @ApiParam({ name: "channel", enum: orderChannels })
  @ApiBody(orderIntakeBody)
  @ApiOkResponse({ description: "Order accepted, replayed, or ignored.", schema: { oneOf: [orderReceipt, ignoredReceipt] } })
  @ApiBadRequestResponse({ description: "Unsupported channel, invalid payload, or unrecognized SKU." })
  @ApiConflictResponse({ description: "The order ID has already been used with different details." })
  receiveOrder(@Param("channel") channel: string, @Body() body: unknown) {
    return this.orders.receiveOrder(channel, body);
  }

  @Get(":channel/:orderId")
  @ApiBearerAuth(buyerBearer)
  @ApiBearerAuth(checkoutBearer)
  @ApiOperation({ summary: "Read an order and its available eSIMs" })
  @ApiParam({ name: "channel", enum: orderChannels })
  @ApiParam({ name: "orderId", description: "Internal order ID returned by order intake." })
  @ApiOkResponse({ schema: { oneOf: [websiteOrder, marketplaceOrder] } })
  @ApiNotFoundResponse({ description: "No order matches the selected channel and credentials." })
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
  @ApiBearerAuth(checkoutBearer)
  @ApiOperation({ summary: "Queue a lookup result for mock marketplace polling" })
  @ApiParam({ name: "channel", enum: marketplaceChannels })
  @ApiBody(polledOrderBody)
  @ApiAcceptedResponse({
    description: "Fixture queued for asynchronous processing.",
    schema: { type: "object", required: ["queued"], properties: { queued: { type: "boolean", enum: [true] } } },
  })
  @ApiBadRequestResponse({ description: "Unsupported marketplace or malformed JSON." })
  poll(@Param("channel") channel: string, @Body() body: unknown) {
    return this.orders.enqueuePolledOrder(channel, body);
  }
}
