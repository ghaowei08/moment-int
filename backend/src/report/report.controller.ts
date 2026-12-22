import { Controller, Get, Header, Query } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from "@nestjs/swagger";
import { RequirePermission } from "../../libs/decorator/require-permission.decorator";
import { reportReadPermission } from "../auth/auth.service";
import { adminBearer } from "../openapi/swagger";
import { ReportService } from "./report.service";

@Controller("reports")
@RequirePermission(reportReadPermission)
@ApiTags("Reports")
@ApiBearerAuth(adminBearer)
export class ReportController {
  constructor(private readonly reports: ReportService) {}

  @Get("profit")
  @Header("Cache-Control", "no-store")
  @ApiOperation({ summary: "Read profit and pending order counts by Malaysia business day and channel" })
  @ApiQuery({ name: "from", required: false, example: "2026-12-01" })
  @ApiQuery({ name: "to", required: false, example: "2026-12-21" })
  profit(@Query("from") from: unknown, @Query("to") to: unknown) {
    return this.reports.profit(from, to);
  }
}
