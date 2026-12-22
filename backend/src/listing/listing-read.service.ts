import { Injectable, NotFoundException } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { PrismaService } from "../database/prisma.service";
import type { ListingPublicDetail, ListingPublicPage } from "../interface/listing.interface";
import { productAllowanceFromKey, productDestinationNames } from "../product/product.service";

const sellable: Prisma.ListingDetailWhereInput = {
  isActive: true,
  confirmedPriceMyr: { gt: 0 },
  product: { isOnSale: true, activationType: "AUTO_ACTIVATE" },
};

const publishedWebsite: Prisma.ListingWhereInput = {
  channel: "WEBSITE",
  state: "PUBLISHED",
  variants: { some: sellable },
};

@Injectable()
export class ListingReadService {
  constructor(private readonly prisma: PrismaService) {}

  listPublic(requestedPage: number, pageSize: number): Promise<ListingPublicPage> {
    return this.prisma.withTransaction(async tx => {
      const total = await tx.listing.count({ where: publishedWebsite });
      const pageCount = Math.ceil(total / pageSize);
      const page = Math.min(requestedPage, Math.max(1, pageCount));
      const listings = await tx.listing.findMany({
        where: publishedWebsite,
        orderBy: [{ destinationKey: "asc" }, { productType: "asc" }, { id: "asc" }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: {
          id: true,
          destinationKey: true,
          productType: true,
          _count: { select: { variants: { where: sellable } } },
          variants: {
            where: sellable,
            orderBy: { confirmedPriceMyr: "asc" },
            take: 1,
            select: { confirmedPriceMyr: true },
          },
        },
      });
      return {
        items: listings.map(listing => ({
          id: listing.id,
          destinationKey: listing.destinationKey,
          destination: productDestinationNames[listing.destinationKey] ?? listing.destinationKey,
          productType: listing.productType,
          fromPriceMyr: listing.variants[0].confirmedPriceMyr!.toFixed(2),
          variationCount: listing._count.variants,
        })),
        page, pageSize, pageCount, total,
      };
    });
  }

  async readPublic(id: string): Promise<ListingPublicDetail> {
    const listing = await this.prisma.listing.findFirst({
      where: { ...publishedWebsite, id },
      select: {
        id: true,
        destinationKey: true,
        productType: true,
        variants: {
          where: sellable,
          orderBy: [{ usageDays: "asc" }, { allowanceKey: "asc" }],
          select: { id: true, allowanceKey: true, usageDays: true, confirmedPriceMyr: true },
        },
      },
    });
    if (!listing || listing.variants.length === 0) throw new NotFoundException("Listing not found");

    const allowances = [...new Set(listing.variants.map(variant => variant.allowanceKey))]
      .map(key => productAllowanceFromKey(key))
      .sort((a, b) => a.sortAmount - b.sortAmount || a.key.localeCompare(b.key));
    return {
      id: listing.id,
      destinationKey: listing.destinationKey,
      destination: productDestinationNames[listing.destinationKey] ?? listing.destinationKey,
      productType: listing.productType,
      allowanceOptions: allowances.map(({ key, label }) => ({ key, label })),
      variations: listing.variants.map(variant => ({
        id: variant.id,
        allowanceKey: variant.allowanceKey,
        days: variant.usageDays,
        priceMyr: variant.confirmedPriceMyr!.toFixed(2),
      })),
    };
  }
}
