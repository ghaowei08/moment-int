import { BadRequestException, Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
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
export class LazadaSettlementManager extends SettlementManager {
  readonly channel = "LAZADA_MY";

  readEvidence(
    input: Record<string, unknown>,
    externalOrderId: string,
  ): SettlementEvidence {
    if (!Array.isArray(input.transactions))
      throw new BadRequestException("Expected a list of finance transactions");
    const confirmed = settlementConfirmed(input.confirmed);
    const statementReference = requiredText(
      input.statementReference,
      "statementReference",
    );
    const covered = settlementCoveredRefunds(input.includedRefunds);
    const refundIds = new Set<string>();
    const transactionIds = new Set<string>();
    let net = new Prisma.Decimal(0);
    const transactions = input.transactions
      .map((raw) => {
        const entry = bodyObject(raw);
        const transactionId = requiredText(
          entry.transactionId,
          "transactionId",
        );
        if (transactionIds.has(transactionId))
          throw new BadRequestException("Duplicate finance transaction ID");
        transactionIds.add(transactionId);
        const orderId = requiredText(entry.orderId, "orderId");
        if (orderId !== externalOrderId)
          throw new BadRequestException(
            "Finance transaction does not match the order",
          );
        const kind = requiredText(entry.kind, "kind");
        if (!["SALE", "FEE", "REFUND", "ADJUSTMENT"].includes(kind)) {
          throw new BadRequestException(
            "Unsupported settlement transaction kind",
          );
        }
        const amount = settlementAmount(entry.amountMyr, "amountMyr", true);
        if (
          (kind === "SALE" && amount.lt(0)) ||
          ((kind === "FEE" || kind === "REFUND") && amount.gt(0))
        ) {
          throw new BadRequestException(
            "Finance transaction amount has the wrong sign",
          );
        }
        net = net.add(amount);
        const refundRequestId =
          kind === "REFUND"
            ? requiredText(entry.refundRequestId, "refundRequestId")
            : null;
        if (refundRequestId) refundIds.add(refundRequestId);
        return {
          transactionId,
          orderId,
          kind,
          amountMyr: amount.toFixed(2),
          refundRequestId,
        };
      })
      .sort((a, b) => (a.transactionId < b.transactionId ? -1 : 1));
    if (
      confirmed &&
      !transactions.some((transaction) => transaction.kind === "SALE")
    ) {
      throw new BadRequestException(
        "Confirmed finance evidence must contain the sale transaction",
      );
    }
    if (
      [...covered.keys()].some((id) => !refundIds.has(id)) ||
      (confirmed && covered.size !== refundIds.size)
    ) {
      throw new BadRequestException(
        "Included buyer refunds must match the finance refund references",
      );
    }
    return {
      source: "LAZADA_FINANCE",
      confirmed,
      sourceAmountMyr: net,
      coveredRefunds: settlementRefundList(covered),
      details: { statementReference, transactions },
    };
  }
}
