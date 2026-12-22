export interface ReportDateRange {
  from?: string;
  to?: string;
}

export interface ReportTotals {
  orders: number;
  pendingOrders: number;
  profitMyr: string | null;
}

export interface ReportProfitData extends Required<ReportDateRange> {
  currency: "MYR";
  timeZone: "Asia/Kuala_Lumpur";
  summary: ReportTotals;
  rows: (ReportTotals & { day: string; channel: "WEBSITE" | "SHOPEE_MY" | "LAZADA_MY" })[];
}

export interface ReportContextValue {
  data: ReportProfitData | null;
  error: string | null;
  loading: boolean;
  setRange: (range: ReportDateRange) => void;
  retry: () => void;
}

export interface ReportResult {
  key: string;
  data: ReportProfitData | null;
  error: string | null;
}
