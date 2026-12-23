import { Injectable } from "@nestjs/common";
import { writeMockMarketplacePrice } from "../../../libs/marketplace/mock-marketplace-price";
import { PrismaService } from "../../database/prisma.service";
import type { PricingUpdate } from "../../interface/pricing.interface";
import { PricingManager } from "../../pricing/pricing.manager";

@Injectable()
export class LazadaPricingManager extends PricingManager {
  readonly channel = "LAZADA_MY";

  constructor(private readonly prisma: PrismaService) {
    super();
  }

  publish(update: PricingUpdate): Promise<void> {
    return writeMockMarketplacePrice(this.prisma, this.channel, update);
  }
}
