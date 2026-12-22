import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  OnApplicationShutdown,
  OnModuleDestroy,
  OnModuleInit,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import { PrismaClient, type EsimUsageState, type MockProviderPurchase, type Prisma } from "@prisma/client";
import { createHash, timingSafeEqual } from "node:crypto";
import { open } from "node:fs/promises";
import { resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { PrismaService } from "../database/prisma.service";
import { bodyObject, requiredText } from "../helper/validation";
import type {
  LookupUnit,
  ProviderLookupReview,
  PurchaseProviderOrder,
  PurchaseProviderResult,
  PurchaseProviderUsage,
  StoredWebhookEvent,
  WebhookEvent,
} from "../interface/purchase.interface";
import { SettlementService } from "../settlement/settlement.service";

const usageProgression: EsimUsageState[] = ["UNKNOWN", "NOT_ACTIVATED", "INSTALLED", "ACTIVATED", "USAGE_RECORDED"];
const providerCheckIntervalMs = 30_000;

const orderUsageStates = new Map<string, PurchaseProviderUsage["state"]>([
  ["NOTACTIVE", "NOT_ACTIVATED"],
  ["ACTIVATED", "ACTIVATED"],
  ["INUSE", "USAGE_RECORDED"],
  ["USED", "USAGE_RECORDED"],
]);

function eventTime(value: unknown, field: string): Date {
  const date = new Date(requiredText(value, field));
  if (Number.isNaN(date.getTime()))
    throw new BadRequestException("Invalid " + field);
  return date;
}

function signatureFields(value: unknown, path: string): string[] {
  if (value == null || value === "") return [];
  if (Array.isArray(value) || typeof value === "object") {
    return Object.entries(value).flatMap(([key, entry]) =>
      signatureFields(entry, path ? path + "." + key : key),
    );
  }
  return [path + String(value)];
}

function mockOrderNo(id: number): string {
  return "MOCK-" + id;
}

@Injectable()
export class PurchaseService implements OnModuleInit, OnModuleDestroy, OnApplicationShutdown {
  private readonly logger = new Logger(PurchaseService.name);
  private timer?: NodeJS.Timeout;
  private running?: Promise<void>;
  private processingWebhooks?: Promise<void>;
  private stopping = false;
  private webhookFailures = 0;
  private lastWebhookFailureAt = 0;

  private providerToken?: { value: string; expiresAt: number };
  private lastProviderRequestAt = 0;

  private readonly inboxPath = process.env.NODE_ENV === "test" && process.env.TEST_DATABASE_URL
    ? process.env.TEST_DATABASE_URL.slice("file:".length).split("?")[0] + ".provider-inbox.db"
    : resolve("prisma/provider-webhook-inbox.db");
  private readonly inboxDb = new PrismaClient({ datasourceUrl: `file:${this.inboxPath.replaceAll("\\", "/")}?connection_limit=1&socket_timeout=2` });

  constructor(
    private readonly prisma: PrismaService,
    private readonly settlements: SettlementService,
  ) {}

  async readReview(idempotencyKey: string) {
    const unit = await this.prisma.esimUnit.findUnique({ where: { idempotencyKey }, select: {
      providerReference: true, providerOrderNo: true, procurementState: true,
      providerReviewReason: true, providerReviewOpenedAt: true, providerReviewResolvedAt: true,
      orderItem: { select: { orderId: true } },
    } });
    if (!unit) throw new NotFoundException("Purchase not found");
    const settlement = await this.settlements.read(unit.orderItem.orderId);
    return { idempotencyKey, ...unit, inboxPending: await this.hasPendingInboxResult(idempotencyKey), settlement: {
      orderId: settlement.orderId, pendingReason: settlement.pendingReason, revision: settlement.revision,
      buyerRefundMyr: settlement.buyerRefundMyr, includedRefundMyr: settlement.includedRefundMyr,
    } };
  }

  async inboxHealth() {
    let stats;
    try {
      stats = await this.readInboxStats();
    } catch {
      throw new ServiceUnavailableException("Provider webhook inbox is unavailable");
    }
    const alerts = [];
    if ((stats.oldestPendingMs ?? 0) >= 60_000) alerts.push("BACKLOG_AGE");
    if (stats.retrying > 0) alerts.push("PROCESSING_RETRIES");
    if (Date.now() - this.lastWebhookFailureAt <= 60_000) alerts.push("RECENT_ACK_FAILURE");
    return { ...stats, webhook503SinceStart: this.webhookFailures, alerts };
  }

  async onModuleInit(): Promise<void> {
    await this.initializeInbox();
    this.timer = setInterval(() => {
      this.schedulePendingPurchases();
      this.scheduleProviderWebhooks();
    }, 200);
  }

  schedulePendingPurchases(): void {
    if (this.stopping) return;
    this.running ??= this.tick()
      .catch(() => this.logger.warn("A purchase worker step failed and will be retried"))
      .finally(() => { this.running = undefined; });
  }

  async onModuleDestroy(): Promise<void> {
    this.stopping = true;
    clearInterval(this.timer);
    await Promise.all([this.running, this.processingWebhooks]);
  }

  async onApplicationShutdown(): Promise<void> {
    await this.inboxDb.$disconnect();
  }

  async receiveProviderWebhook(body: unknown): Promise<void> {
    const verified = this.verifyWebhook(body);
    const result = this.readResult(verified);
    const usage = this.readUsage(verified);
    try {
      await this.appendInboxEvent({ result, usage });
    } catch {
      this.webhookFailures++;
      this.lastWebhookFailureAt = Date.now();
      this.logger.error("Could not persist a provider webhook to the inbox");
      throw new ServiceUnavailableException("Provider webhook could not be stored. Retry delivery.");
    }
  }

  private scheduleProviderWebhooks(): void {
    if (this.stopping) return;
    this.processingWebhooks ??= this.drainProviderWebhooks()
      .catch(() => this.logger.warn("Could not read the provider webhook inbox. Retrying."))
      .finally(() => { this.processingWebhooks = undefined; });
  }

  private async drainProviderWebhooks(): Promise<void> {
    for (const { id, event } of await this.readReadyInboxEvents()) {
      try {
        if (event.result) await this.recordProviderResult(event.result);
        if (event.usage.length > 0) {
          await this.prisma.withTransaction(async tx => {
            for (const evidence of event.usage) await this.applyUsageEvidence(tx, evidence);
          });
        }
        // A crash between the business commit and deletion leaves a safe replay in the inbox.
        await this.completeInboxEvent(id);
      } catch {
        this.logger.warn("Could not process a provider webhook. Retrying from the inbox.");
        await this.deferInboxEvent(id);
      }
    }
  }

  private async applyUsageEvidence(tx: Prisma.TransactionClient, evidence: PurchaseProviderUsage) {
    const identity: Prisma.EsimUnitWhereInput = evidence.channelOrderNo ? {
      providerReference: evidence.channelOrderNo,
      AND: [
        { OR: [{ providerOrderNo: evidence.providerOrderNo }, { providerOrderNo: null }] },
        { OR: [{ iccid: evidence.iccid }, { iccid: null }] },
      ],
    } : { iccid: evidence.iccid };
    const previousStates = usageProgression.slice(0, usageProgression.indexOf(evidence.state));
    const sameStateTime = evidence.state === "NOT_ACTIVATED" ? { lt: evidence.observedAt } : { gt: evidence.observedAt };
    await tx.esimUnit.updateMany({
      where: {
        ...identity,
        procurementState: { in: ["SUBMITTING", "WAITING_PROVIDER", "ISSUED"] },
        OR: [
          { usageState: { in: previousStates } },
          { usageState: evidence.state, usageObservedAt: sameStateTime },
        ],
      },
      data: { usageState: evidence.state, usageObservedAt: evidence.observedAt },
    });
  }

  private async handleProviderResult(input: unknown): Promise<void> {
    const result = this.readResult(input);
    if (result) await this.recordProviderResult(result);
  }

  private async recordProviderResult(result: PurchaseProviderResult): Promise<void> {
    await this.prisma.withTransaction(async tx => {
      if (await this.applyProviderResult(tx, result)) return;
      const id = createHash("sha256").update(JSON.stringify(result)).digest("hex");
      await tx.purchaseProviderEvent.upsert({ where: { id }, create: { id, ...result }, update: {} });
    });
  }

  private async applyProviderResult(tx: Prisma.TransactionClient, result: PurchaseProviderResult): Promise<boolean> {
    const unit = await tx.esimUnit.findUnique({
      where: { idempotencyKey: result.idempotencyKey },
      select: { id: true, providerReference: true, providerOrderNo: true, procurementState: true, providerReviewOpenedAt: true },
    });
    if (!unit || unit.procurementState === "NEW") return false;
    if (unit.procurementState !== "SUBMITTING" && unit.procurementState !== "WAITING_PROVIDER") return true;
    if ((result.channelOrderNo && result.channelOrderNo !== unit.providerReference) ||
        (result.providerOrderNo && unit.providerOrderNo && result.providerOrderNo !== unit.providerOrderNo)) {
      this.logger.warn("Ignored a provider result with conflicting order references");
      await tx.esimUnit.update({ where: { id: unit.id }, data: {
        providerReviewReason: "CONFLICTING_IDENTITY", providerReviewOpenedAt: unit.providerReviewOpenedAt ?? new Date(),
        providerReviewResolvedAt: null,
      } });
      return true;
    }

    await tx.esimUnit.update({
      where: { id: unit.id },
      data: { providerReviewResolvedAt: unit.providerReviewOpenedAt ? new Date() : undefined, ...(result.code === "0000" ? {
        providerOrderNo: result.providerOrderNo,
        iccid: result.iccid,
        lpaPayload: result.lpaPayload,
        procurementState: "ISSUED",
        issuedAt: new Date(),
      } : {
        providerOrderNo: result.providerOrderNo ?? unit.providerOrderNo,
        providerErrorCode: result.code,
        providerErrorMessage: result.message,
        procurementState: "FAILED",
      }) },
    });
    return true;
  }

  private async applyQueuedResults(idempotencyKey: string): Promise<boolean> {
    return this.prisma.withTransaction(async tx => {
      const pending = await tx.purchaseProviderEvent.findMany({
        where: { idempotencyKey }, orderBy: [{ receivedAt: "asc" }, { id: "asc" }],
      });
      for (const event of pending) {
        if (await this.applyProviderResult(tx, event)) {
          await tx.purchaseProviderEvent.delete({ where: { id: event.id } });
        }
      }
      return (await tx.esimUnit.findUnique({ where: { idempotencyKey }, select: { procurementState: true } }))
        ?.procurementState !== "SUBMITTING";
    });
  }

  private async reconcileMissingResults(now: Date): Promise<void> {
    const eligible = {
      submittedAt: { lte: new Date(now.getTime() - providerCheckIntervalMs) },
      AND: [
        { OR: [{ procurementState: "WAITING_PROVIDER" }, { procurementState: "SUBMITTING", qrAccessState: { not: "OPEN" } }] },
        { OR: [{ providerCheckAfter: null }, { providerCheckAfter: { lte: now } }] },
      ],
    } satisfies Prisma.EsimUnitWhereInput;
    const overdue = await this.prisma.esimUnit.findMany({
      where: eligible, select: { id: true, idempotencyKey: true, providerReference: true, providerOrderNo: true,
        providerReviewOpenedAt: true, orderItem: { select: { productCodeSnapshot: true } } },
      orderBy: [{ providerCheckAfter: "asc" }, { id: "asc" }], take: 25,
    });
    for (const unit of overdue) {
      const claimed = await this.prisma.esimUnit.updateMany({
        where: { ...eligible, id: unit.id },
        data: { providerCheckAfter: new Date(now.getTime() + providerCheckIntervalMs) },
      });
      if (!claimed.count) continue;
      const result = await this.lookupMockResult(unit.idempotencyKey, now);
      if (result !== undefined) {
        await this.handleProviderResult(result);
        continue;
      }
      if (unit.providerOrderNo?.startsWith("MOCK-") || await this.prisma.mockProviderPurchase.findUnique({
        where: { idempotencyKey: unit.idempotencyKey }, select: { id: true },
      })) continue;
      const found = await this.lookupProviderResult(unit);
      if (typeof found === "string") {
        await this.prisma.esimUnit.updateMany({ where: { id: unit.id, procurementState: { in: ["WAITING_PROVIDER", "SUBMITTING"] } }, data: {
          providerReviewReason: found, providerReviewOpenedAt: unit.providerReviewOpenedAt ?? now, providerReviewResolvedAt: null,
        } });
      } else if (found) await this.recordProviderResult(found);
    }
  }

  private async tick(): Promise<void> {
    const now = new Date();
    // Pending mock events outlive the process and are handled separately from API acceptance.
    const events = await this.prisma.mockProviderPurchase.findMany({
      where: { processedAt: null, readyAt: { lte: now } },
      orderBy: { id: "asc" },
      take: 25,
    });
    for (const event of events) {
      await this.handleProviderResult(this.mockWebhook(event));
      await this.prisma.mockProviderPurchase.updateMany({
        where: { id: event.id, processedAt: null },
        data: { processedAt: new Date() },
      });
    }
    await this.reconcileMissingResults(now);

    const pending = await this.prisma.esimUnit.findMany({
      where: {
        procurementState: { in: ["NEW", "SUBMITTING"] },
        qrAccessState: "OPEN",
      },
      include: { orderItem: { include: { variation: { include: { product: true } } } } },
      orderBy: { id: "asc" },
      take: 25,
    });
    if (pending.length === 0) return;

    const pricing = await this.prisma.pricingConfig.findUniqueOrThrow({ where: { id: "default" } });
    for (const unit of pending) {
      const claimed = await this.prisma.esimUnit.updateMany({
        where: { id: unit.id, procurementState: unit.procurementState, qrAccessState: "OPEN" },
        data: unit.procurementState === "NEW"
          ? {
            procurementState: "SUBMITTING",
            costUsdSnapshot: unit.orderItem.variation.product.netCostUsd,
            fxUsdToMyr: pricing.usdToMyrRate,
            submittedAt: new Date(),
          }
          : { procurementState: "SUBMITTING" },
      });
      if (!claimed.count) continue;
      if (await this.hasPendingInboxResult(unit.idempotencyKey)) continue;
      if (await this.applyQueuedResults(unit.idempotencyKey)) continue;

      const providerOrderNo = await this.submitProviderOrder({
        idempotencyKey: unit.idempotencyKey,
        channelOrderNo: unit.providerReference,
        productCode: unit.orderItem.productCodeSnapshot,
      });
      if (providerOrderNo === undefined) continue;

      await this.prisma.esimUnit.updateMany({
        where: { id: unit.id, procurementState: "SUBMITTING" },
        data: { providerOrderNo, procurementState: "WAITING_PROVIDER" },
      });
    }
  }

  private async submitProviderOrder(order: PurchaseProviderOrder): Promise<string | undefined> {
    return this.prisma.withTransaction(async (tx) => {
      // The guard and mock dispatch share a SQLite write transaction with one ordering against a refund.
      const dispatchable = await tx.esimUnit.updateMany({
        where: {
          idempotencyKey: order.idempotencyKey,
          procurementState: "SUBMITTING",
          qrAccessState: "OPEN",
        },
        data: { procurementState: "SUBMITTING" },
      });
      if (dispatchable.count === 0) return undefined;

      const row = await tx.mockProviderPurchase.upsert({
        where: { idempotencyKey: order.idempotencyKey },
        create: { ...order, readyAt: new Date(Date.now() + 100) },
        update: {},
      });
      if (
        row.channelOrderNo !== order.channelOrderNo ||
        row.productCode !== order.productCode
      ) {
        throw new Error(
          "Mock provider purchase key has conflicting order details",
        );
      }
      return mockOrderNo(row.id);
    });
  }

  private async lookupMockResult(idempotencyKey: string, now: Date): Promise<unknown> {
    const row = await this.prisma.mockProviderPurchase.findUnique({
      where: { idempotencyKey },
    });
    return row && row.readyAt <= now ? this.mockWebhook(row) : undefined;
  }

  private mockWebhook(row: MockProviderPurchase): unknown {
    return {
      code: "0000",
      msg: "success",
      data: {
        eventType: 1,
        businessType: "ESIM",
        idempotencyKey: row.idempotencyKey,
        orderInfo: {
          orderNo: mockOrderNo(row.id),
          channelOrderNo: row.channelOrderNo,
          iccid: "89000" + String(row.id).padStart(15, "0"),
          qrCode: "LPA:1$mock-esim.invalid$" + row.idempotencyKey,
        },
      },
    };
  }

  private verifyWebhook(input: unknown): Record<string, unknown> {
    const { sign, ...body } = bodyObject(input);
    const secret = process.env.WEBBOOK_PROVIDER_SECRET;
    if (!secret || typeof sign !== "string" || !/^[0-9a-f]{32}$/.test(sign)) {
      throw new UnauthorizedException("Invalid provider signature");
    }
    const fields = signatureFields(body, "").sort((a, b) =>
      Buffer.compare(Buffer.from(a), Buffer.from(b)),
    );
    const expected = createHash("md5")
      .update(secret + fields.join("") + secret)
      .digest();
    if (!timingSafeEqual(expected, Buffer.from(sign, "hex"))) {
      throw new UnauthorizedException("Invalid provider signature");
    }
    return body;
  }

  private readResult(input: unknown): PurchaseProviderResult | undefined {
    const body = bodyObject(input);
    const data = bodyObject(body.data);
    if (data.eventType !== 1 || data.businessType !== "ESIM") return undefined;

    const code = requiredText(body.code, "code");
    const info = data.orderInfo == null ? {} : bodyObject(data.orderInfo);
    const result: PurchaseProviderResult = {
      idempotencyKey: requiredText(data.idempotencyKey, "idempotencyKey"),
      channelOrderNo:
        info.channelOrderNo == null
          ? null
          : requiredText(info.channelOrderNo, "channelOrderNo"),
      providerOrderNo:
        info.orderNo == null ? null : requiredText(info.orderNo, "orderNo"),
      code,
      message:
        body.msg == null || body.msg === ""
          ? null
          : requiredText(body.msg, "msg"),
      iccid: null,
      lpaPayload: null,
    };
    if (code !== "0000") return result;
    if (!result.channelOrderNo || !result.providerOrderNo) {
      throw new BadRequestException(
        "Successful provider results require both order references",
      );
    }
    return {
      ...result,
      iccid: requiredText(info.iccid, "iccid"),
      lpaPayload: requiredText(info.qrCode, "qrCode"),
    };
  }

  private readUsage(body: Record<string, unknown>): PurchaseProviderUsage[] {
    const event = bodyObject(body.data);
    if (
      body.code !== "0000" ||
      event.businessType !== "ESIM" ||
      (event.eventType !== 4 && event.eventType !== 5)
    ) {
      return [];
    }
    if (!Array.isArray(event.data))
      throw new BadRequestException("Expected provider status entries");
    if (event.eventType === 4) {
      return event.data
        .map(bodyObject)
        .filter((profile) => profile.state === "Installed")
        .map((profile) => ({
          iccid: requiredText(profile.iccid, "iccid"),
          channelOrderNo: null,
          providerOrderNo: null,
          state: "INSTALLED",
          observedAt: eventTime(profile.installTime, "installTime"),
        }));
    }
    return event.data.map(bodyObject).flatMap((order) => {
      const state = orderUsageStates.get(String(order.orderStatus));
      if (!state) return [];
      return [
        {
          iccid: requiredText(order.iccid, "iccid"),
          channelOrderNo: requiredText(order.channelOrderNo, "channelOrderNo"),
          providerOrderNo: requiredText(order.orderNo, "orderNo"),
          state,
          observedAt: eventTime(order.statusChangeTime, "statusChangeTime"),
        },
      ];
    });
  }

  private async lookupProviderResult(unit: LookupUnit): Promise<PurchaseProviderResult | ProviderLookupReview | undefined> {
    const { ESIM_PROVIDER_BASE_URL: base, ESIM_PROVIDER_ACCOUNT_ID: accountId, ESIM_PROVIDER_SECRET: secret } = process.env;
    if (!base && !accountId && !secret) return undefined;
    if (!base || !accountId || !secret) return "LOOKUP_UNAVAILABLE";
    try {
      const url = new URL(base);
      if ((url.protocol !== "https:" && !(url.protocol === "http:" && url.hostname === "127.0.0.1")) ||
          url.username || url.password || url.search || url.hash) return "LOOKUP_UNAVAILABLE";

      const endpoint = url.href.replace(/\/$/, "");
      const query = unit.providerOrderNo ? { orderNo: unit.providerOrderNo } : { channelOrderNo: unit.providerReference };
      let reply = await this.postToProvider(endpoint + "/eSIMApi/v2/order/orders", query, await this.getProviderAccessToken(endpoint, accountId, secret));
      if (reply.code === "2003" || reply.code === "2004") {
        this.providerToken = undefined;
        reply = await this.postToProvider(endpoint + "/eSIMApi/v2/order/orders", query, await this.getProviderAccessToken(endpoint, accountId, secret));
      }
      if (reply.code !== "0000") return "LOOKUP_UNAVAILABLE";
      const { list } = bodyObject(reply.data);
      if (!Array.isArray(list)) return "LOOKUP_UNAVAILABLE";
      if (list.length === 0) return "NOT_FOUND";
      const matches = list.map(bodyObject).filter(row => row.channelOrderNo === unit.providerReference &&
        (!unit.providerOrderNo || row.orderNo === unit.providerOrderNo) &&
        row.productCode === unit.orderItem.productCodeSnapshot);
      if (matches.length !== 1 || list.length !== 1) return "CONFLICTING_IDENTITY";
      const row = matches[0];
      if (!["NOTACTIVE", "ACTIVATED", "INUSE", "USED"].includes(String(row.orderStatus)) ||
          !["nodownload", "downloaded", "activated"].includes(String(row.profileStatus)) ||
          typeof row.qrCode !== "string" || !row.qrCode.startsWith("LPA:1$") || !row.cardInfo) return "NOT_DELIVERABLE";
      const iccid = bodyObject(row.cardInfo).iccid;
      if (typeof iccid !== "string" || !/^\d{19,20}$/.test(iccid)) return "NOT_DELIVERABLE";
      return {
        idempotencyKey: unit.idempotencyKey, channelOrderNo: unit.providerReference,
        providerOrderNo: requiredText(row.orderNo, "orderNo"), code: "0000", message: null, iccid,
        lpaPayload: requiredText(row.qrCode, "qrCode"),
      };
    } catch {
      return "LOOKUP_UNAVAILABLE";
    }
  }

  private async getProviderAccessToken(endpoint: string, accountId: string, secret: string): Promise<string> {
    if (this.providerToken && this.providerToken.expiresAt > Date.now()) return this.providerToken.value;
    const response = await this.postToProvider(endpoint + "/oauth/token", { accountId, secret });
    if (response.code !== "0000") throw new Error("Provider token request failed");
    const data = bodyObject(response.data);
    const value = requiredText(data.accessToken, "accessToken");
    if (typeof data.expires !== "number" || !Number.isFinite(data.expires) || data.expires <= 0) {
      throw new Error("Invalid provider token expiry");
    }
    this.providerToken = { value, expiresAt: Date.now() + Math.max(0, data.expires - 30) * 1_000 };
    return value;
  }

  private async postToProvider(url: string, body: object, token?: string) {
    const delay = this.lastProviderRequestAt + 25 - Date.now();
    if (delay > 0) await sleep(delay);
    this.lastProviderRequestAt = Date.now();
    const response = await fetch(url, {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(3_000),
      headers: { "content-type": "application/json;charset=UTF-8", ...(token ? { authorization: "Bearer " + token } : {}) },
      body: JSON.stringify(body),
    });
    if (!response.ok) throw new Error("Provider request failed");
    return bodyObject(await response.json());
  }

  private async initializeInbox(): Promise<void> {
    await (await open(this.inboxPath, "a", 0o600)).close();
    await this.inboxDb.$queryRaw`PRAGMA journal_mode = WAL`;
    await this.inboxDb.$executeRaw`PRAGMA synchronous = FULL`;
    await this.inboxDb.$executeRaw`
      CREATE TABLE IF NOT EXISTS "WebhookInbox" (
        "id" INTEGER PRIMARY KEY AUTOINCREMENT,
        "eventKey" TEXT NOT NULL UNIQUE,
        "purchaseKey" TEXT,
        "payload" TEXT NOT NULL,
        "retryAfter" INTEGER NOT NULL DEFAULT 0,
        "receivedAt" INTEGER NOT NULL DEFAULT 0
      )`;
    await this.inboxDb.$transaction(async tx => {
      const columns = await tx.$queryRaw<{ name: string }[]>`PRAGMA table_info('WebhookInbox')`;
      if (!columns.some(column => column.name === "receivedAt")) {
        await tx.$executeRaw`ALTER TABLE "WebhookInbox" ADD COLUMN "receivedAt" INTEGER NOT NULL DEFAULT 0`;
      }
      await tx.$executeRaw`UPDATE "WebhookInbox" SET "receivedAt" = ${Date.now()} WHERE "receivedAt" = 0`;
    });
    await this.inboxDb.$executeRaw`CREATE INDEX IF NOT EXISTS "WebhookInbox_purchaseKey" ON "WebhookInbox" ("purchaseKey")`;
  }

  private async appendInboxEvent(event: WebhookEvent): Promise<void> {
    const payload = JSON.stringify(event);
    const eventKey = createHash("sha256").update(payload).digest("hex");
    // Return only after SQLite commits the inbox entry with full synchronization.
    await this.inboxDb.$transaction(async tx => {
      const [settings] = await tx.$queryRaw<{ synchronous: bigint }[]>`PRAGMA synchronous`;
      if (!settings || Number(settings.synchronous) < 2) throw new Error("Webhook inbox requires full synchronization");
      await tx.$executeRaw`
        INSERT INTO "WebhookInbox" ("eventKey", "purchaseKey", "payload", "receivedAt")
        VALUES (${eventKey}, ${event.result?.idempotencyKey ?? null}, ${payload}, ${Date.now()})
        ON CONFLICT ("eventKey") DO NOTHING`;
    });
  }

  private async readReadyInboxEvents(): Promise<{ id: bigint; event: WebhookEvent }[]> {
    const rows = await this.inboxDb.$queryRaw<{ id: bigint; payload: string }[]>`
      SELECT "id", "payload" FROM "WebhookInbox" WHERE "retryAfter" <= ${Date.now()} ORDER BY "id" LIMIT 25`;
    return rows.map(({ id, payload }) => {
      const { result, usage } = JSON.parse(payload) as StoredWebhookEvent;
      return { id, event: { result, usage: usage.map(item => ({ ...item, observedAt: new Date(item.observedAt) })) } };
    });
  }

  private async hasPendingInboxResult(idempotencyKey: string): Promise<boolean> {
    const rows = await this.inboxDb.$queryRaw<{ id: bigint }[]>`
      SELECT "id" FROM "WebhookInbox" WHERE "purchaseKey" = ${idempotencyKey} LIMIT 1`;
    return rows.length > 0;
  }

  private async readInboxStats() {
    const [row] = await this.inboxDb.$queryRaw<{ pending: bigint; oldest: bigint | null; retrying: bigint }[]>`
      SELECT COUNT(*) AS "pending", MIN("receivedAt") AS "oldest",
        COUNT(CASE WHEN "retryAfter" > 0 THEN 1 END) AS "retrying" FROM "WebhookInbox"`;
    return { pending: Number(row.pending), retrying: Number(row.retrying),
      oldestPendingMs: row.oldest === null ? null : Math.max(0, Date.now() - Number(row.oldest)) };
  }

  private async completeInboxEvent(id: bigint): Promise<void> {
    await this.inboxDb.$executeRaw`DELETE FROM "WebhookInbox" WHERE "id" = ${id}`;
  }

  private async deferInboxEvent(id: bigint): Promise<void> {
    await this.inboxDb.$executeRaw`UPDATE "WebhookInbox" SET "retryAfter" = ${Date.now() + 1_000} WHERE "id" = ${id}`;
  }
}
