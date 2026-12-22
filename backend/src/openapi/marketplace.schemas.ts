import type { ApiBodyOptions, SchemaObject } from "@nestjs/swagger";
import { checkoutExample, checkoutSchema, demoProductCode, identifier, objectSchema, websiteRefundRequest } from "./api.schemas";

export const marketplaceChannels = ["shopee", "lazada"];

const currency: SchemaObject = { type: "string", enum: ["MYR"] };
const amount: SchemaObject = {
  oneOf: [
    { type: "string", pattern: "^\\d+(?:\\.\\d{1,2})?$" },
    { type: "number", minimum: 0 },
  ],
  description: "Nonnegative MYR amount with up to two decimal places.",
};
const marketplaceId: SchemaObject = {
  oneOf: [identifier, { type: "integer", minimum: 0, maximum: Number.MAX_SAFE_INTEGER }],
};
const status: SchemaObject = { type: "string" };
const shopeeItemIds = { item_id: marketplaceId, model_id: marketplaceId };
const shopeeOrderDetail = (polling: boolean) => objectSchema({
  response: objectSchema({
    order_list: {
      type: "array",
      minItems: 1,
      ...(polling ? { maxItems: 1 } : {}),
      items: objectSchema({
        order_sn: polling ? marketplaceId : identifier,
        currency,
        order_status: status,
        pay_time: { type: "integer", minimum: 0, description: "Use a positive Unix timestamp for paid orders." },
        total_amount: amount,
        item_list: {
          type: "array", minItems: 1,
          items: objectSchema({
            ...shopeeItemIds,
            model_sku: identifier,
            model_quantity_purchased: { type: "integer", minimum: 1, maximum: 100 },
            model_discounted_price: amount,
          }),
        },
      }),
    },
  }),
});

const lazadaLineIds = { trade_order_id: marketplaceId, trade_order_line_id: marketplaceId };
const lazadaNotification = (type: number, data: SchemaObject) => objectSchema({
  site: { type: "string", enum: ["lazada_my"] },
  message_type: { type: "integer", enum: [type] },
  data,
});
const lazadaOrderDetails = {
  payment: objectSchema({ confirmed: { type: "boolean" }, currency, amountMyr: amount }),
  orderItems: objectSchema({
    code: { type: "string", enum: ["0"] },
    data: {
      type: "array", minItems: 1,
      items: objectSchema({
        order_item_id: marketplaceId, order_id: marketplaceId, currency, sku: identifier, paid_price: amount,
      }),
    },
  }),
};

const shopeeOrder = objectSchema({
  notification: objectSchema({ data: objectSchema({ order_sn: marketplaceId }) }),
  orderDetail: shopeeOrderDetail(false),
});
const lazadaOrder = objectSchema({
  notification: lazadaNotification(0, objectSchema({ ...lazadaLineIds, order_status: status })),
  ...lazadaOrderDetails,
});

const shopeeOrderId = "251221SHOPEE1";
const shopeeIds = { item_id: 701, model_id: 702 };
const shopeeDetails = {
  orderDetail: { response: { order_list: [{
    order_sn: shopeeOrderId, currency: "MYR", total_amount: "78.60",
    order_status: "READY_TO_SHIP", pay_time: 1797829500,
    item_list: [{
      ...shopeeIds, model_sku: "SHOPEE_MY/" + demoProductCode,
      model_quantity_purchased: 1, model_discounted_price: "78.60",
    }],
  }] } },
};
const lazadaOrderId = "9600000000000013";
const lazadaIds = { trade_order_id: lazadaOrderId, trade_order_line_id: "904" };
const lazadaDetails = {
  payment: { confirmed: true, currency: "MYR", amountMyr: "78.60" },
  orderItems: { code: "0", data: [{
    order_item_id: lazadaIds.trade_order_line_id, order_id: lazadaOrderId, currency: "MYR",
    sku: "LAZADA_MY/" + demoProductCode, paid_price: "78.60",
  }] },
};

const marketplaceOrderBody = {
  description: "Select the fixture example that matches the channel.",
  schema: { oneOf: [shopeeOrder, lazadaOrder] },
  examples: {
    shopee: {
      summary: "Shopee notification",
      value: { notification: { data: { order_sn: shopeeOrderId } }, ...shopeeDetails },
    },
    lazada: {
      summary: "Lazada notification",
      value: {
        notification: { site: "lazada_my", message_type: 0, data: { ...lazadaIds, order_status: "pending" } },
        ...lazadaDetails,
      },
    },
  },
} satisfies ApiBodyOptions;

export const orderIntakeBody = {
  description: "Select the checkout or notification example that matches the channel.",
  schema: { oneOf: [checkoutSchema, shopeeOrder, lazadaOrder] },
  examples: {
    website: { summary: "Website checkout", value: checkoutExample },
    ...marketplaceOrderBody.examples,
  },
} satisfies ApiBodyOptions;

export const polledOrderBody = {
  description: "Select the polling fixture that matches the channel.",
  schema: {
    oneOf: [
      objectSchema({ orderDetail: shopeeOrderDetail(true) }),
      objectSchema({
        order: objectSchema({ order_id: marketplaceId, order_status: status }),
        ...lazadaOrderDetails,
      }),
    ],
  },
  examples: {
    shopee: { summary: "Shopee order detail", value: shopeeDetails },
    lazada: {
      summary: "Lazada order detail",
      value: { order: { order_id: lazadaOrderId, order_status: "pending" }, ...lazadaDetails },
    },
  },
} satisfies ApiBodyOptions;

const shopeeRefund = objectSchema({
  notification: objectSchema({ data: objectSchema({ return_sn: marketplaceId }) }),
  returnDetail: objectSchema({
    response: objectSchema({
      return_sn: marketplaceId, order_sn: marketplaceId, currency, status,
      refund_amount: { ...amount, description: "Required when refundPaid is true." },
      item: {
        type: "array", minItems: 1, maxItems: 1,
        items: objectSchema({ ...shopeeItemIds, amount: { type: "integer", enum: [1] } }),
      },
    }, ["refund_amount"]),
  }),
  selectedUnitId: { ...identifier, description: "Required when the return line matches multiple eSIMs." },
  refundPaid: { type: "boolean" },
}, ["selectedUnitId", "refundPaid"]);
const lazadaRefund = objectSchema({
  notification: lazadaNotification(10, objectSchema({
    ...lazadaLineIds, reverse_order_id: marketplaceId, reverse_order_line_id: marketplaceId, reverse_status: status,
  })),
  settlement: {
    ...objectSchema({ currency, amountMyr: amount }),
    description: "Required for REFUND_SUCCESS.",
  },
}, ["settlement"]);

export const orderRefundBody = {
  description: "Use the example for the selected channel. Website uses the internal order ID. Marketplace callbacks use the external order and line IDs.",
  schema: { oneOf: [websiteRefundRequest, shopeeRefund, lazadaRefund] },
  examples: {
    website: { summary: "Website refund request", value: websiteRefundRequest.example },
    shopee: {
      summary: "Shopee paid refund",
      value: {
        notification: { data: { return_sn: "SHOPEE-RF-001" } },
        returnDetail: { response: {
          return_sn: "SHOPEE-RF-001", order_sn: shopeeOrderId, currency: "MYR",
          status: "ACCEPTED", refund_amount: "9.25", item: [{ ...shopeeIds, amount: 1 }],
        } },
        refundPaid: true,
      },
    },
    lazada: {
      summary: "Lazada paid refund",
      value: {
        notification: { site: "lazada_my", message_type: 10, data: {
          ...lazadaIds, reverse_order_id: "910", reverse_order_line_id: "911", reverse_status: "REFUND_SUCCESS",
        } },
        settlement: { currency: "MYR", amountMyr: "9.25" },
      },
    },
  },
} satisfies ApiBodyOptions;
