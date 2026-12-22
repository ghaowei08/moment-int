import { Injectable } from "@nestjs/common";
import type { Channel } from "@prisma/client";
import type { ListingDetailPricedProduct, ListingDetailPricing } from "../interface/listing-detail.interface";
import type { ListingCandidate, ListingGroup, ListingLimits } from "../interface/listing.interface";
import type { ProductAllowance, ProductRecord } from "../interface/product.interface";
import {
  defaultListingDetailPricing, formatDecimalUnits, ListingDetailService,
} from "../listing-detail/listing-detail.service";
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

@Injectable()
export class ListingService {
  constructor(private readonly details: ListingDetailService) {}

  createReport(products: readonly ProductRecord[], pricing: ListingDetailPricing = defaultListingDetailPricing) {
    const groups = groupProducts(this.details.priceProducts(products, pricing));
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
          listings.push(this.toListing(band, channel, bands.length > 1));
        }
      }

      if (seenCodes.size !== products.length) {
        throw new Error(channel + " report does not cover the full provider catalogue");
      }

      return { channel, listingCount: listings.length, skuCount: seenCodes.size, listings };
    });

    return { pricing, providerSkuCount: products.length, channels: reportChannels };
  }

  private toListing(rows: ListingDetailPricedProduct[], channel: Channel, isSplit: boolean): ListingGroup {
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
      variations: ordered.map(row => this.details.createDetail(row)),
    };
  }
}
