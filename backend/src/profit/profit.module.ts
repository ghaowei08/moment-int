import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { DatabaseModule } from "../database/database.module";
import { SettlementModule } from "../settlement/settlement.module";
import { ProfitController } from "./profit.controller";
import { ProfitService } from "./profit.service";

@Module({
  imports: [AuthModule, DatabaseModule, SettlementModule],
  controllers: [ProfitController],
  providers: [ProfitService],
  exports: [ProfitService],
})
export class ProfitModule {}
