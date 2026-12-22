import { Module } from "@nestjs/common";
import { AuthModule } from "../../auth/auth.module";
import { WebsiteOrderManager } from "./website-order.manager";
import { WebsitePricingManager } from "./website-pricing.manager";
import { WebsiteRefundManager } from "./website-refund.manager";
import { WebsiteSettlementManager } from "./website-settlement.manager";

@Module({
  imports: [AuthModule],
  providers: [WebsiteOrderManager, WebsitePricingManager, WebsiteRefundManager, WebsiteSettlementManager],
  exports: [WebsiteOrderManager, WebsitePricingManager, WebsiteRefundManager, WebsiteSettlementManager],
})
export class WebsiteModule {}
