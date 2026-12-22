import { BadRequestException, Injectable } from "@nestjs/common";
import {
  entries,
  id,
  money,
  requireMyr,
} from "../../../libs/marketplace/marketplace.validation";
import { AuthService } from "../../auth/auth.service";
import { bodyObject, requiredText } from "../../helper/validation";
import type {
  RefundManager,
  RefundMarketplaceRequest,
} from "../../interface/refund.interface";
import { quantity, shopeeLineId } from "./shopee.validation";

@Injectable()
export class ShopeeRefundManager implements RefundManager {
  constructor(private readonly auth: AuthService) {}

  readRefund(
    raw: unknown,
    authorization: string | undefined,
  ): RefundMarketplaceRequest | undefined {
    this.auth.requireCheckoutToken(authorization);
    const body = bodyObject(raw);
    const notice = bodyObject(bodyObject(body.notification).data);
    const detail = bodyObject(bodyObject(body.returnDetail).response);
    const requestId = id(notice.return_sn, "return_sn");
    if (id(detail.return_sn, "return_sn") !== requestId) {
      throw new BadRequestException(
        "The notice does not match the Shopee return detail",
      );
    }
    requireMyr(detail.currency);
    const release =
      detail.status === "REJECTED"
        ? "REJECTED"
        : detail.status === "CANCELLED"
          ? "WITHDRAWN"
          : undefined;
    if (
      !release &&
      !["REQUESTED", "PROCESSING", "ACCEPTED"].includes(String(detail.status))
    )
      return undefined;
    if (release && body.refundPaid === true)
      throw new BadRequestException(
        "A closed refund cannot also report payment",
      );
    const returns = entries(detail.item, "return items");
    if (returns.length !== 1 || quantity(returns[0].amount) !== 1) {
      throw new BadRequestException(
        "This mock refund must identify a single unit",
      );
    }
    return {
      channel: "SHOPEE_MY",
      requestId,
      externalOrderId: id(detail.order_sn, "order_sn"),
      externalLineId: shopeeLineId(returns[0]),
      selectedUnitId:
        body.selectedUnitId === undefined
          ? undefined
          : requiredText(body.selectedUnitId, "selectedUnitId"),
      paidMyr:
        body.refundPaid === true
          ? money(detail.refund_amount, "refund_amount")
          : undefined,
      release,
    };
  }
}
