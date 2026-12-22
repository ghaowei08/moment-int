import type { SchemaObject } from "@nestjs/swagger";
import { BuyerRefundState, Channel, PricingSyncState, ProcurementState, QrAccessState } from "@prisma/client";

export function objectSchema(
  properties: Record<string, SchemaObject>,
  optional: string[] = [],
): SchemaObject {
  return { type: "object", properties, required: Object.keys(properties).filter(key => !optional.includes(key)) };
}

export const identifier: SchemaObject = { type: "string", minLength: 1, maxLength: 250 };
const text: SchemaObject = { type: "string" };
const boolean: SchemaObject = { type: "boolean" };
const money: SchemaObject = { type: "string", example: "78.60" };
const decimalTypes: SchemaObject[] = [
  { type: "string", pattern: "^\\d+(?:\\.\\d{1,2})?$" },
  { type: "number", minimum: 0, exclusiveMinimum: true },
];

export const demoProductCode = "A-0021-ES-AU-T-ab2-30D/60D-20GB";

export const checkoutExample = {
  checkoutId: "website-order-001",
  buyerToken: "demo-buyer-token-123456789",
  paidAmountMyr: "235.80",
  items: [{ sellerSku: "WEBSITE/" + demoProductCode, quantity: 3 }],
};

export const checkoutSchema = objectSchema({
  checkoutId: { ...identifier, description: "Unique checkout ID. Repeat the same checkout to replay it safely." },
  buyerToken: { ...identifier, minLength: 24, pattern: "^\\S+$", description: "Buyer bearer credential for this order." },
  paidAmountMyr: { oneOf: decimalTypes, description: "Positive MYR amount with up to two decimal places." },
  items: {
    type: "array",
    minItems: 1,
    description: "Use a single line per seller SKU.",
    items: objectSchema({ sellerSku: identifier, quantity: { type: "integer", minimum: 1, maximum: 100 } }),
  },
});

export const orderReceipt = objectSchema({ id: text, replay: boolean });
export const ignoredReceipt = objectSchema({ ignored: { type: "boolean", enum: [true] } });

const unit = objectSchema({
  id: text,
  unitNo: { type: "integer", minimum: 1 },
  procurementState: { type: "string", enum: Object.values(ProcurementState) },
  qrAccessState: { type: "string", enum: Object.values(QrAccessState) },
  lpa: { type: "string", nullable: true, description: "Present when the eSIM is issued and QR access is open." },
}, ["lpa"]);
const orderLine: Record<string, SchemaObject> = {
  sellerSku: text,
  productCode: text,
  quantity: { type: "integer", minimum: 1 },
  unitPriceMyr: money,
  units: { type: "array", items: unit },
};
const order = { id: text, paidAmountMyr: money };

export const websiteOrder = objectSchema({
  ...order, checkoutId: text,
  items: { type: "array", items: objectSchema(orderLine) },
});
export const marketplaceOrder = objectSchema({
  ...order,
  channel: { type: "string", enum: [Channel.SHOPEE_MY, Channel.LAZADA_MY] },
  externalOrderId: text,
  items: { type: "array", items: objectSchema({ ...orderLine, externalLineId: text }) },
});

export const websiteRefundRequest = {
  ...objectSchema({ orderId: identifier, requestId: identifier, unitId: identifier }),
  example: { orderId: "internal-order-id", requestId: "website-refund-001", unitId: "unit-id-from-order" },
};
const refund = { id: text, unitId: text };
export const websiteRefundReceipt = objectSchema({
  ...refund, state: { type: "string", enum: Object.values(BuyerRefundState) },
});
export const paidRefundReceipt = objectSchema({
  ...refund,
  state: { type: "string", enum: [BuyerRefundState.PAID] },
  buyerPaidBackMyr: money,
  providerCreditUsd: { type: "string", nullable: true },
});
export const pendingRefundReceipt = objectSchema({
  ...refund, state: { type: "string", enum: [BuyerRefundState.REQUESTED] },
});

export const providerCreditRequest = objectSchema({
  providerCreditUsd: {
    oneOf: [decimalTypes[0], { type: "number", minimum: 0, multipleOf: 0.01 }],
    description: "Actual credit confirmed by the supplier. Use zero when the supplier credited nothing.",
    example: "0.00",
  },
});

export const providerCreditReceipt = objectSchema({
  ...refund,
  state: { type: "string", enum: Object.values(BuyerRefundState) },
  buyerPaidBackMyr: { ...money, nullable: true },
  providerCreditUsd: { type: "string", example: "0.00" },
});

export const priceOverride = objectSchema({
  overridePriceMyr: {
    oneOf: [...decimalTypes, { type: "string", nullable: true, enum: [null] }],
    description: "Positive MYR amount with up to two decimal places. Use null to restore the base price.",
    example: "12.50",
  },
});
export const priceView = objectSchema({
  listingDetailId: text,
  listingId: text,
  channel: { type: "string", enum: Object.values(Channel) },
  basePriceMyr: money,
  overridePriceMyr: { ...money, nullable: true },
  desiredPriceMyr: money,
  confirmedPriceMyr: { ...money, nullable: true },
  revision: { type: "integer", minimum: 0 },
  syncState: { type: "string", enum: [...Object.values(PricingSyncState), "UNSYNCED"] },
  syncError: { type: "string", nullable: true },
});
