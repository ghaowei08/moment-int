import { ConflictException, Injectable } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { writeMockMarketplacePrice } from "../../../libs/marketplace/mock-marketplace-price";
import { PrismaService } from "../../database/prisma.service";
import type { PricingUpdate } from "../../interface/pricing.interface";
import { PricingManager } from "../../pricing/pricing.manager";
import { SHOPEE_PRICE_RATIO_LIMIT } from "./shopee.constants";

@Injectable()
export class ShopeePricingManager extends PricingManager {
  readonly channel = "SHOPEE_MY";

  constructor(private readonly prisma: PrismaService) {
    super();
  }

  override async validateListing(
    tx: Prisma.TransactionClient, listingId: string, id: string, candidate: Prisma.Decimal,
  ): Promise<void> {
    const details = await tx.listingDetail.findMany({
      where: { listingId, id: { not: id } },
      select: { basePriceMyr: true, overridePriceMyr: true },
    });
    let min = candidate;
    let max = candidate;
    for (const detail of details) {
      const price = detail.overridePriceMyr ?? detail.basePriceMyr;
      if (price.lt(min)) min = price;
      if (price.gt(max)) max = price;
    }
    if (max.gt(min.mul(SHOPEE_PRICE_RATIO_LIMIT.toString()))) {
      throw new ConflictException({
        code: "SHOPEE_PRICE_RANGE",
        message: "Shopee listing highest price must not exceed 7 times the lowest price",
        lowestPriceMyr: min.toFixed(2),
        highestPriceMyr: max.toFixed(2),
      });
    }
  }

  publish(update: PricingUpdate): Promise<void> {
    return writeMockMarketplacePrice(this.prisma, this.channel, update);
  }
}
