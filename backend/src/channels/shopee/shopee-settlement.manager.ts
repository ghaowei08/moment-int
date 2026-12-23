import { BadRequestException, Injectable } from "@nestjs/common";
import {
  settlementAmount,
  settlementConfirmed,
  settlementCoveredRefunds,
  settlementRefundList,
} from "../../../libs/settlement/settlement.validation";
import { bodyObject, requiredText } from "../../helper/validation";
import type { SettlementEvidence } from "../../interface/settlement.interface";
import { SettlementManager } from "../../settlement/settlement.manager";

@Injectable()
export class ShopeeSettlementManager extends SettlementManager {
  readonly channel = "SHOPEE_MY";

  readEvidence(
    input: Record<string, unknown>,
    externalOrderId: string,
  ): SettlementEvidence {
    const escrow = bodyObject(input.escrowDetail);
    const orderSn = requiredText(escrow.order_sn, "order_sn");
    if (orderSn !== externalOrderId)
      throw new BadRequestException("Escrow detail does not match the order");
    const income = bodyObject(escrow.order_income);
    return {
      source: "SHOPEE_ESCROW",
      confirmed: settlementConfirmed(input.confirmed),
      sourceAmountMyr: settlementAmount(
        income.escrow_amount,
        "escrow_amount",
        true,
      ),
      coveredRefunds: settlementRefundList(
        settlementCoveredRefunds(input.includedRefunds),
      ),
      details: { orderSn },
    };
  }
}
