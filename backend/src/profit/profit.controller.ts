import { Controller, Get, Param } from "@nestjs/common";
import { RequirePermission } from "../../libs/decorator/require-permission.decorator";
import { profitReadPermission } from "../auth/auth.service";
import { ProfitService } from "./profit.service";

@Controller("profits/:orderId")
@RequirePermission(profitReadPermission)
export class ProfitController {
  constructor(private readonly profits: ProfitService) {}

  @Get()
  read(@Param("orderId") orderId: string) {
    return this.profits.read(orderId);
  }
}
