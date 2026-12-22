import type { ReportDateRange, ReportProfitData } from "../interface/report.interface";
import { authorizedFetch } from "./authorized-fetch";

export class ReportApiError extends Error {
  constructor(readonly status: number) {
    super(status === 400 ? "Select a valid date range." : "The report could not be loaded. Please try again.");
  }
}

export async function readProfitReport({ from, to }: ReportDateRange, signal: AbortSignal): Promise<ReportProfitData> {
  if (import.meta.env.DEV) {
    const { mockProfitReport } = await import("./report.mock");
    return mockProfitReport({ from, to });
  }

  const query = new URLSearchParams();
  if (from) query.set("from", from);
  if (to) query.set("to", to);
  const response = await authorizedFetch(`/api/reports/profit?${query}`, { signal });
  if (!response.ok) throw new ReportApiError(response.status);
  return response.json();
}
