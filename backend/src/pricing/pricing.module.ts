import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { DatabaseModule } from "../database/database.module";
import { LazadaModule } from "../channels/lazada/lazada.module";
import { ShopeeModule } from "../channels/shopee/shopee.module";
import { WebsiteModule } from "../channels/website/website.module";
import { PricingController } from "./pricing.controller";
import { PricingService } from "./pricing.service";

@Module({
  imports: [AuthModule, DatabaseModule, WebsiteModule, ShopeeModule, LazadaModule],
  controllers: [PricingController],
  providers: [PricingService],
})
export class PricingModule {}
