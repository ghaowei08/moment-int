import { Body, Controller, HttpCode, Post } from "@nestjs/common";
import { ApiBadRequestResponse, ApiOkResponse, ApiOperation, ApiTags, ApiUnauthorizedResponse } from "@nestjs/swagger";
import { PurchaseService } from "./purchase.service";

@Controller("purchases")
@ApiTags("Purchases")
export class PurchaseController {
  constructor(private readonly purchases: PurchaseService) {}

  @Post("provider-webhook")
  @HttpCode(200)
  @ApiOperation({ summary: "Receive a signed eSIM provider webhook" })
  @ApiOkResponse({ description: "Provider event acknowledged." })
  @ApiBadRequestResponse({ description: "Malformed order result." })
  @ApiUnauthorizedResponse({ description: "Invalid provider signature." })
  async receiveProviderWebhook(@Body() body: unknown) {
    await this.purchases.receiveProviderWebhook(body);
    return { code: "0000", msg: "success" };
  }
}
