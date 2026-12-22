import { Injectable } from "@nestjs/common";
import { writeMockMarketplacePrice } from "../../../libs/marketplace/mock-marketplace-price";
import { PrismaService } from "../../database/prisma.service";
import type { PricingUpdate } from "../../interface/pricing.interface";

@Injectable()
export class LazadaPricingManager {
  constructor(private readonly prisma: PrismaService) {}

  publish(update: PricingUpdate): Promise<void> {
    return writeMockMarketplacePrice(this.prisma, "LAZADA_MY", update);
  }
}
