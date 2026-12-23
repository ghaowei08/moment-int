import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Prisma, type Channel } from "@prisma/client";
import { bodyObject, positiveDecimalUnits } from "../helper/validation";
import { PrismaService } from "../database/prisma.service";
import type {
  PricingDetailView,
  PricingPendingUpdate,
} from "../interface/pricing.interface";
import { LazadaPricingManager } from "../channels/lazada/lazada-pricing.manager";
import { ShopeePricingManager } from "../channels/shopee/shopee-pricing.manager";
import { WebsitePricingManager } from "../channels/website/website-pricing.manager";
import type { PricingManager } from "./pricing.manager";

@Injectable()
export class PricingService {
  private readonly managers: Record<Channel, PricingManager>;

  constructor(
    private readonly prisma: PrismaService,
    website: WebsitePricingManager,
    shopee: ShopeePricingManager,
    lazada: LazadaPricingManager,
  ) {
    this.managers = {
      [website.channel]: website,
      [shopee.channel]: shopee,
      [lazada.channel]: lazada,
    };
  }

  async read(id: string): Promise<PricingDetailView> {
    const detail = await this.prisma.listingDetail.findUnique({
      where: { id },
      include: { pricingChanges: { orderBy: { revision: "desc" }, take: 1 } },
    });
    if (!detail) throw new NotFoundException("Listing detail not found");
    const change = detail.pricingChanges[0];
    return {
      listingDetailId: detail.id,
      listingId: detail.listingId,
      channel: detail.channel,
      basePriceMyr: detail.basePriceMyr.toFixed(2),
      overridePriceMyr: detail.overridePriceMyr?.toFixed(2) ?? null,
      desiredPriceMyr: (detail.overridePriceMyr ?? detail.basePriceMyr).toFixed(
        2,
      ),
      confirmedPriceMyr: detail.confirmedPriceMyr?.toFixed(2) ?? null,
      revision: change?.revision ?? 0,
      syncState:
        change?.state ?? (detail.confirmedPriceMyr ? "SYNCED" : "UNSYNCED"),
      syncError: change?.error ?? null,
    };
  }

  async change(id: string, input: unknown): Promise<PricingDetailView> {
    const override = this.parseOverride(bodyObject(input).overridePriceMyr);
    const sync = await this.stage(id, override);
    if (sync) await this.sync(sync);
    return this.read(id);
  }

  private parseOverride(value: unknown): Prisma.Decimal | null {
    if (value === null) return null;
    try {
      const cents = positiveDecimalUnits(value, 2, "overridePriceMyr");
      return new Prisma.Decimal(cents.toString()).div(100);
    } catch {
      throw new BadRequestException(
        "overridePriceMyr must be a positive MYR amount with at most two decimals, or null",
      );
    }
  }

  private stage(
    id: string,
    override: Prisma.Decimal | null,
  ): Promise<PricingPendingUpdate | null> {
    return this.prisma.withTransaction(async (tx) => {
      const detail = await tx.listingDetail.findUnique({ where: { id } });
      if (!detail) throw new NotFoundException("Listing detail not found");

      const pending = await tx.pricingChange.findFirst({
        where: {
          listingId: detail.listingId,
          state: { in: ["PENDING", "FAILED"] },
        },
      });
      const unchanged =
        override === null
          ? detail.overridePriceMyr === null
          : override.eq(detail.overridePriceMyr ?? 0);
      const channel = detail.channel;
      if (unchanged) {
        return pending?.listingDetailId === id && channel !== "WEBSITE"
          ? { ...pending, channel }
          : null;
      }
      if (pending) {
        throw new ConflictException(
          "Listing has an outstanding price update. Retry that update first.",
        );
      }

      const price = override ?? detail.basePriceMyr;
      const manager = this.managers[channel];
      await manager.validateListing(tx, detail.listingId, id, price);

      const { priceRevision } = await tx.listing.update({
        where: { id: detail.listingId },
        data: { priceRevision: { increment: 1 } },
        select: { priceRevision: true },
      });
      const syncedAt = channel === "WEBSITE" ? new Date() : null;
      await tx.listingDetail.update({
        where: { id },
        data: { overridePriceMyr: override },
      });
      const change = await tx.pricingChange.create({
        data: {
          listingId: detail.listingId,
          listingDetailId: id,
          revision: priceRevision,
          targetPriceMyr: price,
          state: syncedAt ? "SYNCED" : "PENDING",
          syncedAt,
        },
      });
      if (syncedAt) await manager.publish(change, { tx, confirmedAt: syncedAt });
      return channel === "WEBSITE" ? null : { ...change, channel };
    });
  }

  private async sync(change: PricingPendingUpdate): Promise<void> {
    const manager = this.managers[change.channel];
    try {
      await manager.publish(change);
    } catch {
      await this.prisma.pricingChange.updateMany({
        where: { id: change.id, state: { not: "SYNCED" } },
        data: {
          state: "FAILED",
          error:
            "Mock marketplace price sync failed. Repeat this override to retry.",
        },
      });
      return;
    }

    await this.prisma.withTransaction(async (tx) => {
      const syncedAt = new Date();
      const updated = await tx.pricingChange.updateMany({
        where: { id: change.id, state: { not: "SYNCED" } },
        data: { state: "SYNCED", error: null, syncedAt },
      });
      if (updated.count === 1) {
        await tx.listingDetail.update({
          where: { id: change.listingDetailId },
          data: {
            confirmedPriceMyr: change.targetPriceMyr,
            priceConfirmedAt: syncedAt,
          },
        });
      }
    });
  }
}
