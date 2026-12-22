import { Controller, Get, Header, Query } from "@nestjs/common";
import { RequirePermission } from "../../libs/decorator/require-permission.decorator";
import { reportReadPermission } from "../auth/auth.service";
import { ReportService } from "./report.service";

@Controller("reports")
@RequirePermission(reportReadPermission)
export class ReportController {
  constructor(private readonly reports: ReportService) {}

  @Get("profit")
  @Header("Cache-Control", "no-store")
  profit(@Query("from") from: unknown, @Query("to") to: unknown) {
    return this.reports.profit(from, to);
  }
}
