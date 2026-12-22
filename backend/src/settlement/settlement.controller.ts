import { Body, Controller, Get, Param, Put } from "@nestjs/common";
import { RequirePermission } from "../../libs/decorator/require-permission.decorator";
import { settlementManagePermission } from "../auth/auth.service";
import { SettlementService } from "./settlement.service";

@Controller("settlements/:orderId")
@RequirePermission(settlementManagePermission)
export class SettlementController {
  constructor(private readonly settlement: SettlementService) {}

  @Get()
  read(@Param("orderId") orderId: string) {
    return this.settlement.read(orderId);
  }

  @Put()
  record(@Param("orderId") orderId: string, @Body() body: unknown) {
    return this.settlement.record(orderId, body);
  }
}
