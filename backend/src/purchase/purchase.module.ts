import { Module } from "@nestjs/common";
import { DatabaseModule } from "../database/database.module";
import { PurchaseProviderService } from "./purchase-provider.service";
import { PurchaseController } from "./purchase.controller";
import { PurchaseService } from "./purchase.service";

@Module({
  imports: [DatabaseModule],
  controllers: [PurchaseController],
  providers: [PurchaseService, PurchaseProviderService],
  exports: [PurchaseService],
})
export class PurchaseModule {}
