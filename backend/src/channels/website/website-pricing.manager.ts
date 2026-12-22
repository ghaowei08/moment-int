import { Injectable } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import type { PricingUpdate } from "../../interface/pricing.interface";

@Injectable()
export class WebsitePricingManager {
  async publish(tx: Prisma.TransactionClient, update: PricingUpdate, confirmedAt: Date): Promise<void> {
    await tx.listingDetail.update({
      where: { id: update.listingDetailId },
      data: { confirmedPriceMyr: update.targetPriceMyr, priceConfirmedAt: confirmedAt },
    });
  }
}
