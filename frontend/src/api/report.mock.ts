import type { ReportDateRange, ReportProfitData } from "../interface/report.interface";

const dayMs = 86_400_000;
const malaysiaOffsetMs = 8 * 60 * 60 * 1000;

function dateBefore(day: string, days: number) {
  return new Date(Date.parse(day) - days * dayMs).toISOString().slice(0, 10);
}

function formatProfit(cents: number | null) {
  return cents === null ? null : (cents / 100).toFixed(2);
}

export function mockProfitReport(range: ReportDateRange): ReportProfitData {
  const today = new Date(Date.now() + malaysiaOffsetMs).toISOString().slice(0, 10);
  const to = range.to ?? today;
  const from = range.from ?? dateBefore(to, 29);
  const channels = [
    { channel: "WEBSITE", averageOrders: 18, profitPerOrder: 1510 },
    { channel: "SHOPEE_MY", averageOrders: 14, profitPerOrder: 1085 },
    { channel: "LAZADA_MY", averageOrders: 8, profitPerOrder: 1255 },
  ] as const;
  const matching = Array.from({ length: 30 }, (_, daysAgo) => {
    const day = dateBefore(today, daysAgo);
    return channels.map(({ channel, averageOrders, profitPerOrder }, index) => {
      const orders = averageOrders + (daysAgo * (7 + index) % 13) - 5;
      const refundedOrders = (daysAgo * 3 + index) % 5;
      const pendingOrders = daysAgo < 3 ? Math.min(orders, (3 - daysAgo) * index) : 0;
      const profitCents = (orders - pendingOrders) * profitPerOrder - refundedOrders * (daysAgo === 10 ? 19000 : 2100);
      return { day, channel, orders, refundedOrders, pendingOrders, profitCents };
    });
  }).flat()
    .filter(({ day }) => day >= from && day <= to);
  const totalProfit = matching.reduce((total, row) => total + row.profitCents, 0);

  return {
    from, to, currency: "MYR", timeZone: "Asia/Kuala_Lumpur",
    summary: {
      orders: matching.reduce((total, row) => total + row.orders, 0),
      pendingOrders: matching.reduce((total, row) => total + row.pendingOrders, 0),
      profitMyr: formatProfit(matching.length ? totalProfit : null),
    },
    rows: matching.map(({ profitCents, ...row }) => ({ ...row, profitMyr: formatProfit(profitCents) })),
  };
}
