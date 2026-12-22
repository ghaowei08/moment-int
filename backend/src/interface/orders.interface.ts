import type { Channel, Prisma } from "@prisma/client";

export type OrdersSource = "notification" | "polling";

export interface OrdersManager {
  readOrder(input: unknown, source: OrdersSource): OrdersStandardOrder | undefined;
}

export interface OrdersStandardOrder {
  channel: Channel;
  externalOrderId: string;
  paidMyr: Prisma.Decimal;
  deliveryCredentialHash: string | null;
  items: { externalLineId: string; sellerSku: string; quantity: number; unitPriceMyr?: Prisma.Decimal }[];
}

export type OrdersMarketplaceChannel = Exclude<Channel, "WEBSITE">;

export type OrdersMarketplacePayload = Record<string, unknown>;

export interface OrdersBuyerUnit {
  id: string;
  unitNo: number;
  procurementState: string;
  qrAccessState: string;
  lpa?: string;
}

export interface OrdersBuyerOrder {
  id: string;
  items: { quantity: number; units: OrdersBuyerUnit[] }[];
}

export interface OrdersMarketplaceRead extends OrdersBuyerOrder {
  channel: OrdersMarketplaceChannel;
  externalOrderId: string;
  paidAmountMyr: string;
  items: { externalLineId: string; quantity: number; units: OrdersBuyerUnit[] }[];
}
