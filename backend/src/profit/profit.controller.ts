import { Controller, Get, Param } from "@nestjs/common";
import {
  ApiBearerAuth, ApiForbiddenResponse, ApiNotFoundResponse, ApiOkResponse, ApiOperation, ApiParam, ApiTags,
  ApiUnauthorizedResponse,
} from "@nestjs/swagger";
import { RequirePermission } from "../../libs/decorator/require-permission.decorator";
import { profitReadPermission } from "../auth/auth.service";
import { adminBearer } from "../openapi/swagger";
import { ProfitService } from "./profit.service";

@Controller("profits/:orderId")
@RequirePermission(profitReadPermission)
@ApiTags("Profit")
@ApiBearerAuth(adminBearer)
@ApiParam({ name: "orderId", description: "Internal order ID." })
@ApiUnauthorizedResponse({ description: "Missing or invalid credential." })
@ApiForbiddenResponse({ description: "The caller lacks profit read permission." })
@ApiNotFoundResponse({ description: "Order not found." })
export class ProfitController {
  constructor(private readonly profits: ProfitService) {}

  @Get()
  @ApiOperation({ summary: "Read order profit and its MYR breakdown" })
  @ApiOkResponse({ description: "Order revenue, purchase costs, supplier credits and profit or pending reasons." })
  read(@Param("orderId") orderId: string) {
    return this.profits.read(orderId);
  }
}
