import { Module } from "@nestjs/common";
import { DatabaseModule } from "../database/database.module";
import { PurchaseController } from "./purchase.controller";
import { PurchaseService } from "./purchase.service";
import { AuthModule } from "../auth/auth.module";
import { SettlementModule } from "../settlement/settlement.module";

@Module({
  imports: [DatabaseModule, AuthModule, SettlementModule],
  controllers: [PurchaseController],
  providers: [PurchaseService],
  exports: [PurchaseService],
})
export class PurchaseModule {}
