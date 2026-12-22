import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { LazadaModule } from "../channels/lazada/lazada.module";
import { ShopeeModule } from "../channels/shopee/shopee.module";
import { WebsiteModule } from "../channels/website/website.module";
import { DatabaseModule } from "../database/database.module";
import { RefundController } from "./refund.controller";
import { RefundService } from "./refund.service";

@Module({
  imports: [AuthModule, DatabaseModule, WebsiteModule, ShopeeModule, LazadaModule],
  controllers: [RefundController],
  providers: [RefundService],
})
export class RefundModule {}
