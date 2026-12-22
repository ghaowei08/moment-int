import { BadRequestException, Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../database/prisma.service";
import type { ReportProfitRow, ReportProfitView } from "../interface/report.interface";
import { profitUnitSelect, ProfitService } from "../profit/profit.service";
import { SettlementService } from "../settlement/settlement.service";

const dayMs = 24 * 60 * 60 * 1000;
const malaysiaOffsetMs = 8 * 60 * 60 * 1000;

function businessDay(date: Date): string {
  return new Date(date.getTime() + malaysiaOffsetMs).toISOString().slice(0, 10);
}

function dayStart(value: unknown, field: string): Date {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new BadRequestException(field + " must use YYYY-MM-DD");
  }
  const start = new Date(value + "T00:00:00+08:00");
  if (Number.isNaN(start.getTime()) || businessDay(start) !== value) {
    throw new BadRequestException(field + " must be a real calendar date");
  }
  return start;
}

function addProfit(current: Prisma.Decimal | null, value: string | null) {
  if (value === null) return current;
  return (current ?? new Prisma.Decimal(0)).add(value);
}

@Injectable()
export class ReportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settlement: SettlementService,
    private readonly profits: ProfitService,
  ) {}

  async profit(fromInput: unknown, toInput: unknown): Promise<ReportProfitView> {
    const to = dayStart(toInput ?? businessDay(new Date()), "to");
    const from = fromInput === undefined ? new Date(to.getTime() - 29 * dayMs) : dayStart(fromInput, "from");
    if (from > to) throw new BadRequestException("The start date must be on or before the end date");

    return this.prisma.withTransaction(async tx => {
      const orders = await tx.order.findMany({
        where: { paidAt: { gte: from, lt: new Date(to.getTime() + dayMs) } },
        orderBy: [{ paidAt: "desc" }, { channel: "asc" }],
        include: {
          settlement: true,
          refunds: { include: { unit: true } },
          items: { select: { units: { select: profitUnitSelect } } },
        },
      });
      const grouped = new Map<string, Omit<ReportProfitRow, "profitMyr"> & { profit: Prisma.Decimal | null }>();
      let total: Prisma.Decimal | null = null;
      let pendingOrders = 0;
      for (const order of orders) {
        const day = businessDay(order.paidAt);
        const key = `${day}:${order.channel}`;
        const row = grouped.get(key) ?? { day, channel: order.channel, orders: 0, refundedOrders: 0, pendingOrders: 0, profit: null };
        const { profitMyr } = this.profits.calculate(this.settlement.view(order), order.items.flatMap(item => item.units));
        row.orders++;
        if (order.refunds.some(({ unit }) => unit?.buyerRefundState === "PAID")) row.refundedOrders++;
        if (profitMyr === null) {
          row.pendingOrders++;
          pendingOrders++;
        }
        row.profit = addProfit(row.profit, profitMyr);
        total = addProfit(total, profitMyr);
        grouped.set(key, row);
      }
      return {
        from: businessDay(from), to: businessDay(to), currency: "MYR", timeZone: "Asia/Kuala_Lumpur",
        summary: { orders: orders.length, pendingOrders, profitMyr: total?.toFixed(2) ?? null },
        rows: [...grouped.values()]
          .sort((a, b) => b.day.localeCompare(a.day) || a.channel.localeCompare(b.channel))
          .map(({ profit, ...row }) => ({ ...row, profitMyr: profit?.toFixed(2) ?? null })),
      };
    });
  }
}
