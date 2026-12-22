import { Body, Controller, Headers, HttpCode, Param, Patch, Post, UseGuards } from "@nestjs/common";
import { RequirePermission } from "../../libs/decorator/require-permission.decorator";
import { CheckoutGuard } from "../../libs/guard/checkout.guard";
import { refundRecordProviderCreditPermission } from "../auth/auth.service";
import { RefundService } from "./refund.service";

@Controller()
export class RefundController {
  constructor(private readonly refunds: RefundService) {}

  @Post("orders/:channel/refunds")
  @HttpCode(200)
  refund(@Param("channel") channel: string, @Headers("authorization") auth: string | undefined, @Body() body: unknown) {
    return this.refunds.receiveRefund(channel, body, auth);
  }

  @Post("orders/website/refunds/:refundId/complete")
  @HttpCode(200)
  @UseGuards(CheckoutGuard)
  completeRefund(@Param("refundId") refundId: string, @Body() body: unknown) {
    return this.refunds.completeWebsiteRefund(refundId, body);
  }

  @Post("orders/website/refunds/:refundId/reject")
  @HttpCode(200)
  @UseGuards(CheckoutGuard)
  rejectRefund(@Param("refundId") refundId: string) {
    return this.refunds.rejectWebsiteRefund(refundId);
  }

  @Post("orders/website/refunds/:refundId/withdraw")
  @HttpCode(200)
  withdrawRefund(@Param("refundId") refundId: string, @Headers("authorization") auth: string | undefined) {
    return this.refunds.withdrawWebsiteRefund(refundId, auth);
  }

  @Patch("refunds/:refundId/provider-credit")
  @RequirePermission(refundRecordProviderCreditPermission)
  recordProviderCredit(@Param("refundId") refundId: string, @Body() body: unknown) {
    return this.refunds.recordProviderCredit(refundId, body);
  }
}
