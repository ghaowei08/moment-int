import { Injectable, NotFoundException } from "@nestjs/common";
import type { Channel, Prisma, ProductType } from "@prisma/client";
import { PrismaService } from "../database/prisma.service";
import type { ListingDetailPricedProduct, ListingDetailPricing } from "../interface/listing-detail.interface";
import type { ListingCandidate, ListingGroup, ListingLimits, ListingPublicDetail, ListingPublicPage } from "../interface/listing.interface";
import type { ProductAllowance, ProductRecord } from "../interface/product.interface";
import {
  defaultListingDetailPricing, formatDecimalUnits, ListingDetailService,
} from "../listing-detail/listing-detail.service";
import { productAllowanceFromKey, productDestinationNames } from "../product/product.service";
import { SHOPEE_PRICE_RATIO_LIMIT } from "../channels/shopee/shopee.constants";

const channels = ["WEBSITE", "SHOPEE_MY", "LAZADA_MY"] as const satisfies readonly Channel[];

const limitsByChannel: Record<Channel, ListingLimits> = {
  WEBSITE: {},
  SHOPEE_MY: { skuCap: 50, priceRatioCap: SHOPEE_PRICE_RATIO_LIMIT },
  LAZADA_MY: { skuCap: 60 },
};

function compareAllowances(a: ProductAllowance, b: ProductAllowance): number {
  if (a.sortAmount !== b.sortAmount) {
    return a.sortAmount < b.sortAmount ? -1 : 1;
  }
  return a.key < b.key ? -1 : a.key === b.key ? 0 : 1;
}

function priceRange(rows: readonly ListingDetailPricedProduct[]): { min: bigint; max: bigint } {
  let min = rows[0].priceCents;
  let max = min;
  for (const { priceCents } of rows) {
    if (priceCents < min) min = priceCents;
    if (priceCents > max) max = priceCents;
  }
  return { min, max };
}

function fits(rows: readonly ListingDetailPricedProduct[], limits: ListingLimits): boolean {
  if (limits.skuCap !== undefined && rows.length > limits.skuCap) {
    return false;
  }
  if (limits.priceRatioCap !== undefined) {
    const { min, max } = priceRange(rows);
    return max <= min * limits.priceRatioCap;
  }
  return true;
}

function daysOf(rows: readonly ListingDetailPricedProduct[]): number[] {
  return [...new Set(rows.map(row => row.days))].sort((a, b) => a - b);
}

function splitByDays(rows: readonly ListingDetailPricedProduct[], limits: ListingLimits): ListingDetailPricedProduct[][] | undefined {
  const rowsByDay = new Map<number, ListingDetailPricedProduct[]>();
  for (const row of rows) {
    const dayRows = rowsByDay.get(row.days) ?? [];
    dayRows.push(row);
    rowsByDay.set(row.days, dayRows);
  }

  const bands: ListingDetailPricedProduct[][] = [];
  let current: ListingDetailPricedProduct[] = [];
  for (const day of [...rowsByDay.keys()].sort((a, b) => a - b)) {
    const dayRows = rowsByDay.get(day)!;
    if (!fits(dayRows, limits)) {
      return undefined;
    }
    const candidate = [...current, ...dayRows];
    if (fits(candidate, limits)) {
      current = candidate;
    } else {
      bands.push(current);
      current = dayRows;
    }
  }
  if (current.length > 0) bands.push(current);
  return bands;
}

function allowanceOptions(rows: readonly ListingDetailPricedProduct[]): ProductAllowance[] {
  const byKey = new Map(rows.map(row => [row.allowance.key, row.allowance]));
  return [...byKey.values()].sort(compareAllowances);
}

function shopeeBands(rows: readonly ListingDetailPricedProduct[], limits: ListingLimits): ListingDetailPricedProduct[][] | undefined {
  const finite = rows.filter(row => !row.allowance.unlimited);
  const unlimited = rows.filter(row => row.allowance.unlimited);
  const allowances = allowanceOptions(finite);
  const best: (ListingCandidate | undefined)[] = Array(allowances.length + 1);
  best[allowances.length] = { bands: [], allowanceGroups: 0 };

  // Try a longer range first so that tied candidates always use the same partition.
  for (let start = allowances.length - 1; start >= 0; start--) {
    for (let end = allowances.length; end > start; end--) {
      const suffix = best[end];
      if (!suffix) continue;

      const keys = new Set(allowances.slice(start, end).map(allowance => allowance.key));
      const bands = splitByDays(finite.filter(row => keys.has(row.allowance.key)), limits);
      if (!bands) continue;

      const candidate = {
        bands: [...bands, ...suffix.bands],
        allowanceGroups: 1 + suffix.allowanceGroups,
      };
      const previous = best[start];
      if (!previous || candidate.bands.length < previous.bands.length ||
          (candidate.bands.length === previous.bands.length &&
           candidate.allowanceGroups < previous.allowanceGroups)) {
        best[start] = candidate;
      }
    }
  }

  const unlimitedBands = splitByDays(unlimited, limits);
  if (!best[0] || !unlimitedBands) return undefined;
  return [...best[0].bands, ...unlimitedBands];
}

function groupProducts(products: readonly ListingDetailPricedProduct[]): Map<string, ListingDetailPricedProduct[]> {
  const groups = new Map<string, ListingDetailPricedProduct[]>();
  for (const product of products) {
    const key = product.destinationKey + "/" + product.type;
    const group = groups.get(key) ?? [];
    group.push(product);
    groups.set(key, group);
  }
  return groups;
}

export function createListingReport(
  details: ListingDetailService,
  products: readonly ProductRecord[],
  pricing: ListingDetailPricing = defaultListingDetailPricing,
) {
  const groups = groupProducts(details.priceProducts(products, pricing));
  const groupKeys = [...groups.keys()].sort();
  const reportChannels = channels.map(channel => {
    const limits = limitsByChannel[channel];
    const seenCodes = new Set<string>();
    const listings: ListingGroup[] = [];

    for (const key of groupKeys) {
      const rows = groups.get(key)!;
      const bands = channel === "SHOPEE_MY" ? shopeeBands(rows, limits) : splitByDays(rows, limits);
      if (!bands) {
        throw new Error(channel + " cannot group " + key + " under its listing limits");
      }

      for (const band of bands) {
        if (!fits(band, limits)) {
          throw new Error(channel + " generated an invalid listing for " + key);
        }
        for (const { code } of band) {
          if (seenCodes.has(code)) {
            throw new Error(channel + " assigned product more than once: " + code);
          }
          seenCodes.add(code);
        }
        listings.push(toListing(details, band, channel, bands.length > 1));
      }
    }

    if (seenCodes.size !== products.length) {
      throw new Error(channel + " report does not cover the full provider catalogue");
    }

    return { channel, listingCount: listings.length, skuCount: seenCodes.size, listings };
  });

  return { pricing, providerSkuCount: products.length, channels: reportChannels };
}

function toListing(
  details: ListingDetailService, rows: ListingDetailPricedProduct[], channel: Channel, isSplit: boolean,
): ListingGroup {
  const { destination, destinationKey, type } = rows[0];
  const { min, max } = priceRange(rows);
  const ordered = [...rows].sort((a, b) => compareAllowances(a.allowance, b.allowance) || a.days - b.days);
  const allowances = allowanceOptions(rows).map(({ key, label }) => ({ key, label }));
  const days = daysOf(rows);
  const plan = type === "DAILY_PACK" ? "Daily Pass" : "Data Plan";
  const titleParts = [`${destination} ${plan}`];
  if (isSplit) {
    if (channel === "SHOPEE_MY") {
      titleParts.push(allowances.map(option => option.label).join(" / "));
    }
    const firstDay = days[0];
    const lastDay = days[days.length - 1];
    titleParts.push(firstDay === lastDay
      ? `${firstDay} ${firstDay === 1 ? "day" : "days"}`
      : `${firstDay}–${lastDay} days`);
  }
  return {
    title: titleParts.join(" · "),
    destinationKey,
    destination,
    type,
    allowanceOptions: allowances,
    dayOptions: days,
    skuCount: rows.length,
    priceMyr: {
      min: formatDecimalUnits(min, 2),
      max: formatDecimalUnits(max, 2),
      maxToMinRatio: formatDecimalUnits((max * 10_000n + min / 2n) / min, 4),
    },
    variations: ordered.map(row => details.createDetail(row)),
  };
}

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
export class ListingService {
  constructor(
    private readonly details: ListingDetailService,
    private readonly prisma: PrismaService,
  ) {}

  createReport(products: readonly ProductRecord[], pricing: ListingDetailPricing = defaultListingDetailPricing) {
    return createListingReport(this.details, products, pricing);
  }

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
          id: true, listingId: true, sellerSku: true, allowanceKey: true, usageDays: true, confirmedPriceMyr: true,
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
          sellerSku: variant.sellerSku,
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
