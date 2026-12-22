import { Injectable, NotFoundException } from "@nestjs/common";
import type { Prisma, ProductType } from "@prisma/client";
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

  listPlans(requestedPage: number, pageSize: number, filters: {
    country?: string; type?: ProductType; allowance?: string; days?: number;
  }) {
    const websitePlans: Prisma.ListingDetailWhereInput = {
      ...sellable,
      channel: "WEBSITE",
      listing: { channel: "WEBSITE", state: "PUBLISHED" },
    };
    const where: Prisma.ListingDetailWhereInput = {
      ...websitePlans,
      listing: { channel: "WEBSITE", state: "PUBLISHED", destinationKey: filters.country, productType: filters.type },
      allowanceKey: filters.allowance,
      usageDays: filters.days,
    };
    return this.prisma.withTransaction(async tx => {
      const variants = await tx.listingDetail.findMany({
        where,
        select: {
          id: true, listingId: true, allowanceKey: true, usageDays: true, confirmedPriceMyr: true,
          listing: { select: { destinationKey: true, productType: true } },
        },
      });
      const options = await tx.listingDetail.findMany({
        where: websitePlans,
        distinct: ["listingId", "allowanceKey", "usageDays"],
        select: { allowanceKey: true, usageDays: true, listing: { select: { destinationKey: true, productType: true } } },
      });
      const destinationName = (key: string) => productDestinationNames[key] ?? key;
      const sorted = variants.map(variant => ({
        ...variant,
        destination: destinationName(variant.listing.destinationKey),
        allowance: productAllowanceFromKey(variant.allowanceKey),
      })).sort((a, b) =>
        a.destination.localeCompare(b.destination) ||
        a.listing.productType.localeCompare(b.listing.productType) ||
        a.usageDays - b.usageDays ||
        a.allowance.sortAmount - b.allowance.sortAmount ||
        a.allowance.label.localeCompare(b.allowance.label) ||
        a.id.localeCompare(b.id),
      );
      const total = sorted.length;
      const pageCount = Math.ceil(total / pageSize);
      const page = Math.min(requestedPage, Math.max(1, pageCount));
      const inCountry = options.filter(option => !filters.country || option.listing.destinationKey === filters.country);
      const inType = inCountry.filter(option => !filters.type || option.listing.productType === filters.type);
      const inAllowance = inType.filter(option => !filters.allowance || option.allowanceKey === filters.allowance);
      const allowances = [...new Set(inType.map(option => option.allowanceKey))]
        .map(key => productAllowanceFromKey(key)).sort((a, b) => a.sortAmount - b.sortAmount || a.label.localeCompare(b.label));

      return {
        items: sorted.slice((page - 1) * pageSize, page * pageSize).map(variant => ({
          id: variant.id,
          listingId: variant.listingId,
          destination: variant.destination,
          productType: variant.listing.productType,
          allowanceKey: variant.allowanceKey,
          allowanceLabel: variant.allowance.label,
          days: variant.usageDays,
          priceMyr: variant.confirmedPriceMyr!.toFixed(2),
        })),
        options: {
          countries: [...new Set(options.map(option => option.listing.destinationKey))].sort()
            .map(key => ({ key, label: destinationName(key) })),
          types: [...new Set(inCountry.map(option => option.listing.productType))].sort(),
          allowances: allowances.map(({ key, label }) => ({ key, label })),
          days: [...new Set(inAllowance.map(option => option.usageDays))].sort((a, b) => a - b),
        },
        page, pageSize, pageCount, total,
      };
    });
  }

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
