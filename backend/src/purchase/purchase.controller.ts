import { Body, Controller, Get, HttpCode, Param, Post, ServiceUnavailableException } from "@nestjs/common";
import { RequirePermission } from "../../libs/decorator/require-permission.decorator";
import { settlementManagePermission } from "../auth/auth.service";
import { PurchaseService } from "./purchase.service";

@Controller("purchases")
export class PurchaseController {
  constructor(private readonly purchases: PurchaseService) {}

  @Get("review/:idempotencyKey")
  @RequirePermission(settlementManagePermission)
  readReview(@Param("idempotencyKey") key: string) {
    return this.purchases.readReview(key);
  }

  @Get("inbox/health")
  @RequirePermission(settlementManagePermission)
  async inboxHealth() {
    const health = await this.purchases.inboxHealth();
    if (health.alerts.length) throw new ServiceUnavailableException(health);
    return health;
  }

  @Post("provider-webhook")
  @HttpCode(200)
  async receiveProviderWebhook(@Body() body: unknown) {
    await this.purchases.receiveProviderWebhook(body);
    return { code: "0000", msg: "success" };
  }
}
