import { Injectable } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import type { PricingUpdate } from "../../interface/pricing.interface";
import { PricingManager } from "../../pricing/pricing.manager";

@Injectable()
export class WebsitePricingManager extends PricingManager {
  readonly channel = "WEBSITE";

  async publish(
    update: PricingUpdate,
    confirmation?: { tx: Prisma.TransactionClient; confirmedAt: Date },
  ): Promise<void> {
    if (!confirmation) throw new Error("Website price publication requires the staging transaction");
    const { tx, confirmedAt } = confirmation;
    await tx.listingDetail.update({
      where: { id: update.listingDetailId },
      data: { confirmedPriceMyr: update.targetPriceMyr, priceConfirmedAt: confirmedAt },
    });
  }
}
