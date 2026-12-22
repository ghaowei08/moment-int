import { Module } from "@nestjs/common";
import { AuthModule } from "../../auth/auth.module";
import { DatabaseModule } from "../../database/database.module";
import { ShopeeOrderManager } from "./shopee-order.manager";
import { ShopeePricingManager } from "./shopee-pricing.manager";
import { ShopeeRefundManager } from "./shopee-refund.manager";
import { ShopeeSettlementManager } from "./shopee-settlement.manager";

@Module({
  imports: [AuthModule, DatabaseModule],
  providers: [ShopeeOrderManager, ShopeePricingManager, ShopeeRefundManager, ShopeeSettlementManager],
  exports: [ShopeeOrderManager, ShopeePricingManager, ShopeeRefundManager, ShopeeSettlementManager],
})
export class ShopeeModule {}
