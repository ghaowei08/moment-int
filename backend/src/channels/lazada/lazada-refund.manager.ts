import { Injectable } from "@nestjs/common";
import {
  id,
  money,
  requireMyr,
} from "../../../libs/marketplace/marketplace.validation";
import { AuthService } from "../../auth/auth.service";
import { bodyObject } from "../../helper/validation";
import type { RefundMarketplaceRequest } from "../../interface/refund.interface";
import { RefundManager } from "../../refund/refund.manager";
import { lazadaData } from "./lazada.validation";

@Injectable()
export class LazadaRefundManager extends RefundManager {
  readonly channel = "LAZADA_MY";

  constructor(private readonly auth: AuthService) {
    super();
  }

  readRefund(
    raw: unknown,
    authorization: string | undefined,
  ): RefundMarketplaceRequest | undefined {
    this.auth.requireCheckoutToken(authorization);
    const body = bodyObject(raw);
    const notice = lazadaData(body, 10);
    const release =
      notice.reverse_status === "REFUND_REJECTED"
        ? "REJECTED"
        : notice.reverse_status === "REFUND_CANCELLED"
          ? "WITHDRAWN"
          : undefined;
    if (
      !release &&
      !["REFUND_INIT", "REFUND_PENDING", "REFUND_SUCCESS"].includes(
        String(notice.reverse_status),
      )
    )
      return undefined;
    const externalOrderId = id(notice.trade_order_id, "trade_order_id");
    const externalLineId = id(
      notice.trade_order_line_id,
      "trade_order_line_id",
    );
    const reverseOrderId = id(notice.reverse_order_id, "reverse_order_id");
    const reverseLineId = id(
      notice.reverse_order_line_id,
      "reverse_order_line_id",
    );
    const settled =
      notice.reverse_status === "REFUND_SUCCESS"
        ? bodyObject(body.settlement)
        : undefined;
    if (settled) requireMyr(settled.currency);
    return {
      channel: this.channel,
      externalOrderId,
      externalLineId,
      requestId: reverseOrderId + ":" + reverseLineId,
      paidMyr: settled
        ? money(settled.amountMyr, "settlement.amountMyr")
        : undefined,
      release,
    };
  }
}
