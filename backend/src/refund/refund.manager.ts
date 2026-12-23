import type { Channel } from "@prisma/client";
import type { RefundRequest } from "../interface/refund.interface";

export abstract class RefundManager {
  abstract readonly channel: Channel;

  abstract readRefund(input: unknown, authorization: string | undefined): RefundRequest | undefined;
}
