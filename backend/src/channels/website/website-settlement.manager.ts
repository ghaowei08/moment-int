import { Injectable } from "@nestjs/common";
import { settlementAmount } from "../../../libs/settlement/settlement.validation";
import { requiredText } from "../../helper/validation";
import type {
  SettlementEvidence,
  SettlementManager,
} from "../../interface/settlement.interface";

@Injectable()
export class WebsiteSettlementManager implements SettlementManager {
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
