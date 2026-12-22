import type { Channel } from "@prisma/client";

export interface ReportProfitTotals {
  orders: number;
  pendingOrders: number;
  profitMyr: string | null;
}

export interface ReportProfitRow extends ReportProfitTotals {
  day: string;
  channel: Channel;
  refundedOrders: number;
}

export interface ReportProfitView {
  from: string;
  to: string;
  currency: "MYR";
  timeZone: "Asia/Kuala_Lumpur";
  summary: ReportProfitTotals;
  rows: ReportProfitRow[];
}
