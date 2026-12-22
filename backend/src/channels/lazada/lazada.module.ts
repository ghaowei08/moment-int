import { Module } from "@nestjs/common";
import { AuthModule } from "../../auth/auth.module";
import { DatabaseModule } from "../../database/database.module";
import { LazadaOrderManager } from "./lazada-order.manager";
import { LazadaPricingManager } from "./lazada-pricing.manager";
import { LazadaRefundManager } from "./lazada-refund.manager";
import { LazadaSettlementManager } from "./lazada-settlement.manager";

@Module({
  imports: [AuthModule, DatabaseModule],
  providers: [
    LazadaOrderManager,
    LazadaPricingManager,
    LazadaRefundManager,
    LazadaSettlementManager,
  ],
  exports: [
    LazadaOrderManager,
    LazadaPricingManager,
    LazadaRefundManager,
    LazadaSettlementManager,
  ],
})
export class LazadaModule {}
