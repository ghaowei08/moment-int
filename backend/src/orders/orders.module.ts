import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { DatabaseModule } from "../database/database.module";
import { LazadaModule } from "../channels/lazada/lazada.module";
import { ShopeeModule } from "../channels/shopee/shopee.module";
import { WebsiteModule } from "../channels/website/website.module";
import { PurchaseModule } from "../purchase/purchase.module";
import { OrderController } from "./order.controller";
import { OrdersService } from "./orders.service";

@Module({
  imports: [
    AuthModule,
    DatabaseModule,
    WebsiteModule,
    ShopeeModule,
    LazadaModule,
    PurchaseModule,
  ],
  controllers: [OrderController],
  providers: [OrdersService],
  exports: [OrdersService],
})
export class OrdersModule {}
