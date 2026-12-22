import { Module } from "@nestjs/common";
import { ListingModule } from "./listing/listing.module";
import { OrdersModule } from "./orders/orders.module";
import { PricingModule } from "./pricing/pricing.module";
import { ProductModule } from "./product/product.module";
import { ProfitModule } from "./profit/profit.module";
import { RefundModule } from "./refund/refund.module";
import { ReportModule } from "./report/report.module";
import { SettlementModule } from "./settlement/settlement.module";

@Module({
  imports: [
    ProductModule,
    ListingModule,
    OrdersModule,
    RefundModule,
    PricingModule,
    SettlementModule,
    ProfitModule,
    ReportModule,
  ],
})
export class AppModule {}
