import { Body, Controller, Get, Param, Put } from "@nestjs/common";
import {
  ApiBadRequestResponse, ApiBearerAuth, ApiBody, ApiConflictResponse, ApiForbiddenResponse, ApiNotFoundResponse,
  ApiOperation, ApiParam, ApiTags, ApiUnauthorizedResponse,
} from "@nestjs/swagger";
import { RequirePermission } from "../../libs/decorator/require-permission.decorator";
import { settlementManagePermission } from "../auth/auth.service";
import { adminBearer } from "../openapi/swagger";
import { SettlementService } from "./settlement.service";

@Controller("settlements/:orderId")
@RequirePermission(settlementManagePermission)
@ApiTags("Settlement")
@ApiBearerAuth(adminBearer)
@ApiParam({ name: "orderId", description: "Internal order ID." })
@ApiUnauthorizedResponse({ description: "Missing or invalid credential." })
@ApiForbiddenResponse({ description: "The caller lacks settlement permission." })
@ApiNotFoundResponse({ description: "Order not found." })
export class SettlementController {
  constructor(private readonly settlement: SettlementService) {}

  @Get()
  @ApiOperation({ summary: "Read the order's net settlement and refund reconciliation" })
  read(@Param("orderId") orderId: string) {
    return this.settlement.read(orderId);
  }

  @Put()
  @ApiOperation({ summary: "Record Website fee evidence or a complete marketplace statement revision" })
  @ApiBody({
    schema: {
      type: "object", required: ["revision", "currency"],
      properties: { revision: { type: "integer", minimum: 1 }, currency: { type: "string", enum: ["MYR"] } },
    },
    examples: {
      website: { value: { revision: 1, currency: "MYR", receiptReference: "fee-001", feeMyr: "1.20" } },
      shopee: { value: {
        revision: 1, currency: "MYR", confirmed: true,
        escrowDetail: { order_sn: "SHP-001", order_income: { escrow_amount: "20.75" } },
        includedRefunds: [{ requestId: "return-001", amountMyr: "9.25" }],
      } },
      lazada: { value: {
        revision: 1, currency: "MYR", confirmed: true, statementReference: "statement-001",
        transactions: [
          { transactionId: "sale-001", orderId: "LZ-001", kind: "SALE", amountMyr: "35.50" },
          { transactionId: "fee-001", orderId: "LZ-001", kind: "FEE", amountMyr: "-5.50" },
          { transactionId: "refund-001", orderId: "LZ-001", kind: "REFUND", amountMyr: "-8.75", refundRequestId: "910:911" },
        ],
        includedRefunds: [{ requestId: "910:911", amountMyr: "9.25" }],
      } },
    },
  })
  @ApiBadRequestResponse({ description: "Invalid MYR amount, revision or order evidence." })
  @ApiConflictResponse({ description: "Stale revision or conflicting evidence for the same revision." })
  record(@Param("orderId") orderId: string, @Body() body: unknown) {
    return this.settlement.record(orderId, body);
  }
}
