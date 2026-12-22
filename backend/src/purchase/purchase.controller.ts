import { Body, Controller, HttpCode, Post } from "@nestjs/common";
import { PurchaseService } from "./purchase.service";

@Controller("purchases")
export class PurchaseController {
  constructor(private readonly purchases: PurchaseService) {}

  @Post("provider-webhook")
  @HttpCode(200)
  async receiveProviderWebhook(@Body() body: unknown) {
    await this.purchases.receiveProviderWebhook(body);
    return { code: "0000", msg: "success" };
  }
}
