import { Body, Controller, Headers, HttpCode, Param, Patch, Post, UseGuards } from "@nestjs/common";
import {
  ApiBadRequestResponse, ApiBearerAuth, ApiBody, ApiConflictResponse, ApiForbiddenResponse, ApiNotFoundResponse,
  ApiOkResponse, ApiOperation, ApiParam, ApiTags, ApiUnauthorizedResponse,
} from "@nestjs/swagger";
import { RequirePermission } from "../../libs/decorator/require-permission.decorator";
import { CheckoutGuard } from "../../libs/guard/checkout.guard";
import { refundRecordProviderCreditPermission } from "../auth/auth.service";
import {
  ignoredReceipt, paidRefundReceipt, pendingRefundReceipt, providerCreditReceipt, providerCreditRequest, websiteRefundReceipt,
} from "../openapi/api.schemas";
import { marketplaceChannels, orderRefundBody } from "../openapi/marketplace.schemas";
import { adminBearer, buyerBearer, checkoutBearer } from "../openapi/swagger";
import { RefundService } from "./refund.service";

const refundChannels = ["website", ...marketplaceChannels];

@Controller()
@ApiTags("Refunds")
@ApiUnauthorizedResponse({ description: "Missing or invalid bearer credential." })
export class RefundController {
  constructor(private readonly refunds: RefundService) {}

  @Post("orders/:channel/refunds")
  @HttpCode(200)
  @ApiBearerAuth(buyerBearer)
  @ApiBearerAuth(checkoutBearer)
  @ApiOperation({ summary: "Receive a refund for any sales channel" })
  @ApiParam({ name: "channel", enum: refundChannels })
  @ApiBody(orderRefundBody)
  @ApiOkResponse({
    description: "Refund held, paid, replayed, or ignored.",
    schema: { anyOf: [websiteRefundReceipt, pendingRefundReceipt, paidRefundReceipt, ignoredReceipt] },
  })
  @ApiBadRequestResponse({ description: "Unsupported channel or invalid refund request." })
  @ApiNotFoundResponse({ description: "No matching order or eSIM." })
  @ApiConflictResponse({ description: "The selected eSIM is ambiguous or the request conflicts with an existing refund." })
  refund(@Param("channel") channel: string, @Headers("authorization") auth: string | undefined, @Body() body: unknown) {
    return this.refunds.receiveRefund(channel, body, auth);
  }

  @Post("orders/website/refunds/:refundId/complete")
  @HttpCode(200)
  @UseGuards(CheckoutGuard)
  @ApiBearerAuth(checkoutBearer)
  @ApiOperation({ summary: "Confirm a website refund in the demo" })
  @ApiParam({ name: "refundId", description: "ID returned by the website refund request." })
  @ApiBody({ required: false, schema: {
    type: "object",
    properties: { buyerPaidBackMyr: { type: "string", example: "9.25", description: "Actual amount refunded. Defaults to the selected eSIM's paid price." } },
  } })
  @ApiOkResponse({ description: "Refund paid and eSIM access revoked.", schema: paidRefundReceipt })
  @ApiBadRequestResponse({ description: "Invalid refund amount or amount exceeds the selected eSIM's paid price." })
  @ApiNotFoundResponse({ description: "Website refund not found." })
  @ApiConflictResponse({ description: "The refund amount conflicts with an existing payment." })
  completeRefund(@Param("refundId") refundId: string, @Body() body: unknown) {
    return this.refunds.completeWebsiteRefund(refundId, body);
  }

  @Patch("refunds/:refundId/provider-credit")
  @RequirePermission(refundRecordProviderCreditPermission)
  @ApiBearerAuth(adminBearer)
  @ApiOperation({ summary: "Record the supplier credit for a refund" })
  @ApiParam({ name: "refundId", description: "Internal refund ID returned by the refund request." })
  @ApiBody({ schema: providerCreditRequest })
  @ApiOkResponse({ schema: providerCreditReceipt })
  @ApiBadRequestResponse({ description: "Invalid USD amount." })
  @ApiForbiddenResponse({ description: "The caller lacks permission to record supplier credits." })
  @ApiNotFoundResponse({ description: "Refund not found." })
  recordProviderCredit(@Param("refundId") refundId: string, @Body() body: unknown) {
    return this.refunds.recordProviderCredit(refundId, body);
  }
}
