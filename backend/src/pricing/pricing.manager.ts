import type { Channel, Prisma } from "@prisma/client";
import type { PricingUpdate } from "../interface/pricing.interface";

export abstract class PricingManager {
  abstract readonly channel: Channel;

  validateListing(
    _tx: Prisma.TransactionClient,
    _listingId: string,
    _id: string,
    _candidate: Prisma.Decimal,
  ): Promise<void> {
    return Promise.resolve();
  }

  abstract publish(
    update: PricingUpdate,
    confirmation?: { tx: Prisma.TransactionClient; confirmedAt: Date },
  ): Promise<void>;
}
