import { BadRequestException, Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { AuthService } from "../../auth/auth.service";
import {
  bodyObject,
  positiveDecimalUnits,
  requiredText,
} from "../../helper/validation";
import type { RefundWebsiteRequest } from "../../interface/refund.interface";
import { RefundManager } from "../../refund/refund.manager";

@Injectable()
export class WebsiteRefundManager extends RefundManager {
  readonly channel = "WEBSITE";

  constructor(private readonly auth: AuthService) {
    super();
  }

  buyerCredential(authorization: string | undefined): string {
    return this.auth.buyerCredential(authorization);
  }

  readRefund(
    input: unknown,
    authorization: string | undefined,
  ): RefundWebsiteRequest {
    const deliveryCredentialHash = this.buyerCredential(authorization);
    const body = bodyObject(input);
    return {
      channel: this.channel,
      deliveryCredentialHash,
      orderId: requiredText(body.orderId, "orderId"),
      requestId: requiredText(body.requestId, "requestId"),
      unitId: requiredText(body.unitId, "unitId"),
    };
  }

  readCompletionAmount(input: unknown): Prisma.Decimal | undefined {
    const amount =
      input === undefined ? undefined : bodyObject(input).buyerPaidBackMyr;
    if (amount === undefined) return undefined;
    try {
      return new Prisma.Decimal(
        positiveDecimalUnits(amount, 2, "buyerPaidBackMyr").toString(),
      ).div(100);
    } catch {
      throw new BadRequestException(
        "buyerPaidBackMyr must be a positive MYR amount with at most two decimal places",
      );
    }
  }
}
