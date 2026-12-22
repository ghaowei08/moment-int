import { BadRequestException, Injectable, UnauthorizedException } from "@nestjs/common";
import type { MockProviderPurchase } from "@prisma/client";
import { createHash, timingSafeEqual } from "node:crypto";
import { bodyObject, requiredText } from "../common/validation";
import { PrismaService } from "../database/prisma.service";
import type { PurchaseProviderOrder, PurchaseProviderResult, PurchaseProviderUsage } from "../interface/purchase.interface";

const orderUsageStates = new Map<string, PurchaseProviderUsage["state"]>([
  ["NOTACTIVE", "NOT_ACTIVATED"],
  ["ACTIVATED", "ACTIVATED"],
  ["INUSE", "USAGE_RECORDED"],
  ["USED", "USAGE_RECORDED"],
]);

function eventTime(value: unknown, field: string): Date {
  const date = new Date(requiredText(value, field));
  if (Number.isNaN(date.getTime())) throw new BadRequestException("Invalid " + field);
  return date;
}

function signatureFields(value: unknown, path: string): string[] {
  if (value == null || value === "") return [];
  if (Array.isArray(value) || typeof value === "object") {
    return Object.entries(value).flatMap(([key, entry]) =>
      signatureFields(entry, path ? path + "." + key : key));
  }
  return [path + String(value)];
}

function mockOrderNo(id: number): string {
  return "MOCK-" + id;
}

@Injectable()
export class PurchaseProviderService {
  constructor(private readonly prisma: PrismaService) {}

  async submit(order: PurchaseProviderOrder): Promise<string | undefined> {
    const row = await this.prisma.mockProviderPurchase.upsert({
      where: { idempotencyKey: order.idempotencyKey },
      create: { ...order, readyAt: new Date(Date.now() + 100) },
      update: {},
    });
    if (row.channelOrderNo !== order.channelOrderNo || row.productCode !== order.productCode) {
      throw new Error("Mock provider purchase key has conflicting order details");
    }
    // An absent response leaves the unit SUBMITTING for a retry with the same key.
    return mockOrderNo(row.id);
  }

  mockWebhook(row: MockProviderPurchase): unknown {
    return {
      code: "0000", msg: "success",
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

  verifyWebhook(input: unknown): Record<string, unknown> {
    const { sign, ...body } = bodyObject(input);
    const secret = process.env.ESIM_PROVIDER_WEBHOOK_SECRET;
    if (!secret || typeof sign !== "string" || !/^[0-9a-f]{32}$/.test(sign)) {
      throw new UnauthorizedException("Invalid provider signature");
    }
    const fields = signatureFields(body, "").sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)));
    const expected = createHash("md5").update(secret + fields.join("") + secret).digest();
    if (!timingSafeEqual(expected, Buffer.from(sign, "hex"))) {
      throw new UnauthorizedException("Invalid provider signature");
    }
    return body;
  }

  readResult(input: unknown): PurchaseProviderResult | undefined {
    const body = bodyObject(input);
    const data = bodyObject(body.data);
    if (data.eventType !== 1 || data.businessType !== "ESIM") return undefined;

    const code = requiredText(body.code, "code");
    const info = data.orderInfo == null ? {} : bodyObject(data.orderInfo);
    const result: PurchaseProviderResult = {
      idempotencyKey: requiredText(data.idempotencyKey, "idempotencyKey"),
      channelOrderNo: info.channelOrderNo == null ? null : requiredText(info.channelOrderNo, "channelOrderNo"),
      providerOrderNo: info.orderNo == null ? null : requiredText(info.orderNo, "orderNo"),
      code,
      message: body.msg == null || body.msg === "" ? null : requiredText(body.msg, "msg"),
      iccid: null,
      lpaPayload: null,
    };
    if (code !== "0000") return result;
    if (!result.channelOrderNo || !result.providerOrderNo) {
      throw new BadRequestException("Successful provider results require both order references");
    }
    return {
      ...result,
      iccid: requiredText(info.iccid, "iccid"),
      lpaPayload: requiredText(info.qrCode, "qrCode"),
    };
  }

  readUsage(body: Record<string, unknown>): PurchaseProviderUsage[] {
    const event = bodyObject(body.data);
    if (body.code !== "0000" || event.businessType !== "ESIM" || (event.eventType !== 4 && event.eventType !== 5)) {
      return [];
    }
    if (!Array.isArray(event.data)) throw new BadRequestException("Expected provider status entries");
    if (event.eventType === 4) {
      return event.data.map(bodyObject).filter(profile => profile.state === "Installed").map(profile => ({
        iccid: requiredText(profile.iccid, "iccid"),
        channelOrderNo: null,
        providerOrderNo: null,
        state: "INSTALLED",
        observedAt: eventTime(profile.installTime, "installTime"),
      }));
    }
    return event.data.map(bodyObject).flatMap(order => {
      const state = orderUsageStates.get(String(order.orderStatus));
      if (!state) return [];
      return [{
        iccid: requiredText(order.iccid, "iccid"),
        channelOrderNo: requiredText(order.channelOrderNo, "channelOrderNo"),
        providerOrderNo: requiredText(order.orderNo, "orderNo"),
        state,
        observedAt: eventTime(order.statusChangeTime, "statusChangeTime"),
      }];
    });
  }
}
