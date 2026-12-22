import type { Channel } from "@prisma/client";
import type { PrismaService } from "../../src/database/prisma.service";
import type { PricingUpdate } from "../../src/interface/pricing.interface";

export async function writeMockMarketplacePrice(
  prisma: PrismaService, channel: Exclude<Channel, "WEBSITE">, update: PricingUpdate,
): Promise<void> {
  await prisma.withTransaction(async tx => {
    const current = await tx.pricingMarketplacePrice.findUnique({
      where: { listingDetailId: update.listingDetailId },
    });
    if (current && current.revision > update.revision) return;
    if (current?.revision === update.revision) {
      if (current.channel !== channel || !current.priceMyr.eq(update.targetPriceMyr)) {
        throw new Error("Mock marketplace revision has a conflicting payload");
      }
      return;
    }

    const data = { channel, revision: update.revision, priceMyr: update.targetPriceMyr };
    await tx.pricingMarketplacePrice.upsert({
      where: { listingDetailId: update.listingDetailId },
      create: { listingDetailId: update.listingDetailId, ...data },
      update: data,
    });
  });
}
