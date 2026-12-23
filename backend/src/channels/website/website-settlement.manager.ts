import { Injectable } from "@nestjs/common";
import { settlementAmount } from "../../../libs/settlement/settlement.validation";
import { requiredText } from "../../helper/validation";
import type { SettlementEvidence } from "../../interface/settlement.interface";
import { SettlementManager } from "../../settlement/settlement.manager";

@Injectable()
export class WebsiteSettlementManager extends SettlementManager {
  readonly channel = "WEBSITE";

  readEvidence(input: Record<string, unknown>): SettlementEvidence {
    return {
      source: "WEBSITE_PAYMENT",
      confirmed: true,
      sourceAmountMyr: settlementAmount(input.feeMyr, "feeMyr"),
      coveredRefunds: [],
      details: {
        receiptReference: requiredText(
          input.receiptReference,
          "receiptReference",
        ),
      },
    };
  }
}
