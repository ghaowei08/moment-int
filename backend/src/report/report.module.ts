import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { DatabaseModule } from "../database/database.module";
import { ProfitModule } from "../profit/profit.module";
import { SettlementModule } from "../settlement/settlement.module";
import { ReportController } from "./report.controller";
import { ReportService } from "./report.service";

@Module({
  imports: [AuthModule, DatabaseModule, ProfitModule, SettlementModule],
  controllers: [ReportController],
  providers: [ReportService],
})
export class ReportModule {}
