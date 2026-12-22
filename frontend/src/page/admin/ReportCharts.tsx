import { Box, Card, Stack, Tooltip, Typography } from "@mui/material";
import { formatMyr } from "../../helper/money";
import type { ReportChannel, ReportProfitData } from "../../interface/report.interface";

export const channelNames = { WEBSITE: "Website", SHOPEE_MY: "Shopee MY", LAZADA_MY: "Lazada MY" };
const channelColors = { WEBSITE: "#08766f", SHOPEE_MY: "#5269a9", LAZADA_MY: "#d19a3d" };
const channels = Object.keys(channelNames) as ReportChannel[];
const orderColor = "#08766f";
const refundColor = "#d6634e";
const dayMs = 86_400_000;
const dateFormat = new Intl.DateTimeFormat("en-MY", { day: "numeric", month: "short", timeZone: "UTC" });
const axisFormat = new Intl.NumberFormat("en-MY", { notation: "compact", maximumFractionDigits: 1 });
const cardStyle = { p: { xs: 2, sm: 2.5 }, minWidth: 0 };
const markerStyle = { width: 9, height: 9, borderRadius: "50%", flexShrink: 0 };

function readCharts(data: ReportProfitData) {
  const totals = channels.map(channel => ({ channel, orders: 0, refundedOrders: 0 }));
  const dailyProfit = new Map<number, number | null>();
  for (const row of data.rows) {
    const channel = totals[channels.indexOf(row.channel)];
    channel.orders += row.orders;
    channel.refundedOrders += row.refundedOrders;
    const time = Date.parse(row.day);
    const current = dailyProfit.get(time) ?? null;
    dailyProfit.set(time, row.profitMyr === null ? current : (current ?? 0) + Math.round(Number(row.profitMyr) * 100));
  }
  return { totals, dailyProfit };
}

type ChannelTotals = ReturnType<typeof readCharts>["totals"];

function DailyProfit({ data, dailyProfit }: { data: ReportProfitData; dailyProfit: Map<number, number | null> }) {
  const start = Date.parse(data.from);
  const end = Date.parse(data.to);
  const points: { time: number; cents: number | null }[] = [];
  let previous = start - dayMs;
  for (const [time, cents] of [...dailyProfit].sort(([a], [b]) => a - b)) {
    if (time - previous > dayMs) {
      points.push({ time: previous + dayMs, cents: 0 });
      if (time - previous > 2 * dayMs) points.push({ time: time - dayMs, cents: 0 });
    }
    points.push({ time, cents });
    previous = time;
  }
  if (end > previous) {
    points.push({ time: previous + dayMs, cents: 0 });
    if (end > previous + dayMs) points.push({ time: end, cents: 0 });
  }

  const values = points.map(point => point.cents ?? 0);
  const low = values.reduce((min, cents) => Math.min(min, cents), 0);
  const high = values.reduce((max, cents) => Math.max(max, cents), 0);
  const interval = 10 ** Math.floor(Math.log10(Math.max((high - low) / 4, 100)));
  const step = Math.ceil((high - low) / (interval * 4)) * interval || interval;
  const min = Math.floor(low / step) * step;
  const max = Math.max(step, Math.ceil(high / step) * step);
  const ticks = Array.from({ length: (max - min) / step + 1 }, (_, i) => max - i * step);
  const days = (end - start) / dayMs;
  const timeTicks = Array.from({ length: Math.min(5, days + 1) }, (_, i) =>
    start + Math.round(i * days / Math.max(1, Math.min(4, days))) * dayMs,
  );
  const x = (time: number) => days === 0 ? 50 : (time - start) * 100 / (end - start);
  const y = (cents: number) => (max - cents) * 100 / (max - min);
  const path = points.map(({ time, cents }, i) =>
    cents === null ? "" : `${i === 0 || points[i - 1].cents === null ? "M" : "L"} ${x(time)} ${y(cents)}`,
  ).join(" ");

  return (
    <Card variant="outlined" sx={cardStyle} aria-labelledby="daily-pnl-title">
      <Typography component="h2" variant="h6" id="daily-pnl-title">Daily P&amp;L</Typography>
      <Typography variant="body2" color="text.secondary">Confirmed profit in MYR by payment date</Typography>
      {data.summary.profitMyr === null ? (
        <Typography sx={{ py: 5 }} color="text.secondary">No confirmed profit in this date range.</Typography>
      ) : (
        <Box sx={{ mt: 3, pb: 3, pl: 6, pr: 2.5 }}>
          <Box sx={{ height: { xs: 145, sm: 195 }, position: "relative" }}>
            {ticks.map(cents => (
              <Box key={cents} sx={{
                position: "absolute", insetInline: 0, top: `${y(cents)}%`,
                borderTop: 1, borderColor: cents === 0 ? "text.secondary" : "divider",
              }}>
                <Typography aria-hidden variant="caption" color="text.secondary"
                  sx={{ position: "absolute", right: "100%", mr: 1, transform: "translateY(-50%)", whiteSpace: "nowrap" }}>
                  {axisFormat.format(cents / 100)}
                </Typography>
              </Box>
            ))}
            <Box component="svg" aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none"
              sx={{ position: "absolute", inset: 0, width: "100%", height: "100%", overflow: "visible" }}>
              <path d={path} fill="none" stroke={orderColor} strokeWidth="2.5" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
            </Box>
            {[...dailyProfit].map(([time, cents]) => cents === null ? null : (
              <Tooltip key={time} title={`${dateFormat.format(time)} · ${formatMyr(String(cents / 100))}`}>
                <Box component="span" tabIndex={0} aria-label={`${dateFormat.format(time)}, ${formatMyr(String(cents / 100))}`}
                  sx={{
                    ...markerStyle, position: "absolute", left: `${x(time)}%`, top: `${y(cents)}%`,
                    transform: "translate(-50%, -50%)", bgcolor: orderColor, border: "2px solid white",
                    width: 10, height: 10, "&:focus-visible": { outline: `2px solid ${orderColor}` },
                  }} />
              </Tooltip>
            ))}
            {timeTicks.map(time => (
              <Typography key={time} aria-hidden variant="caption" color="text.secondary" sx={{
                position: "absolute", left: `${x(time)}%`, top: "100%", mt: 1,
                transform: "translateX(-50%)", whiteSpace: "nowrap",
                display: { xs: time === start || time === end ? "block" : "none", sm: "block" },
              }}>{dateFormat.format(time)}</Typography>
            ))}
          </Box>
        </Box>
      )}
    </Card>
  );
}

function ChannelOrders({ totals }: { totals: ChannelTotals }) {
  const maxOrders = Math.max(...totals.map(({ orders }) => orders));
  return (
    <Card variant="outlined" sx={cardStyle} aria-labelledby="channel-orders-title">
      <Typography component="h2" variant="h6" id="channel-orders-title">Orders by channel</Typography>
      <Stack direction="row" flexWrap="wrap" columnGap={2} mt={0.5}>
        {[{ label: "Other orders", color: orderColor }, { label: "Refunded orders", color: refundColor }].map(({ label, color }) => (
          <Stack key={label} direction="row" alignItems="center" spacing={0.75}>
            <Box sx={{ ...markerStyle, bgcolor: color }} />
            <Typography variant="caption" color="text.secondary">{label}</Typography>
          </Stack>
        ))}
      </Stack>
      <Stack spacing={2} mt={2}>
        {totals.map(({ channel, orders, refundedOrders }) => (
          <Box key={channel}>
            <Stack direction="row" justifyContent="space-between" alignItems="baseline" gap={1} mb={0.5}>
              <Typography variant="body2" fontWeight={650}>{channelNames[channel]}</Typography>
              <Typography variant="caption" color="text.secondary">{orders} orders · {refundedOrders} refunded</Typography>
            </Stack>
            <Box aria-hidden sx={{ height: 10, bgcolor: "action.hover", borderRadius: 5, overflow: "hidden", display: "flex" }}>
              <Box sx={{ bgcolor: orderColor, width: `${(orders - refundedOrders) * 100 / maxOrders}%` }} />
              <Box sx={{ bgcolor: refundColor, width: `${refundedOrders * 100 / maxOrders}%` }} />
            </Box>
          </Box>
        ))}
      </Stack>
      <Typography variant="caption" color="text.secondary" display="block" mt={2}>
        Includes partial refunds. Orders are grouped by payment date.
      </Typography>
    </Card>
  );
}

function ChannelMix({ totals, orderCount }: { totals: ChannelTotals; orderCount: number }) {
  let offset = 0;
  const slices = totals.map(({ channel, orders }) => {
    const start = offset;
    offset += orders / orderCount * 100;
    return `${channelColors[channel]} ${start}% ${offset}%`;
  });
  return (
    <Card variant="outlined" sx={cardStyle} aria-labelledby="channel-mix-title">
      <Typography component="h2" variant="h6" id="channel-mix-title">Order share</Typography>
      <Typography variant="body2" color="text.secondary">Share of paid orders by channel</Typography>
      <Stack direction={{ xs: "column", sm: "row" }} alignItems="center" gap={2.5} mt={2}>
        <Box aria-hidden sx={{
          flexShrink: 0, borderRadius: "50%", width: 144, height: 144, p: 2, display: "grid",
          background: `conic-gradient(${slices.join(", ")})`,
        }}>
          <Stack justifyContent="center" alignItems="center" sx={{ borderRadius: "50%", bgcolor: "background.paper" }}>
            <Typography fontWeight={750} fontSize={23} lineHeight={1.15}>{orderCount}</Typography>
            <Typography variant="caption" color="text.secondary">Orders</Typography>
          </Stack>
        </Box>
        <Stack spacing={1.25} sx={{ width: "100%" }}>
          {totals.map(({ channel, orders }) => (
            <Stack key={channel} direction="row" spacing={1} alignItems="center">
              <Box sx={{ ...markerStyle, bgcolor: channelColors[channel] }} />
              <Typography variant="body2" flex={1}>{channelNames[channel]}</Typography>
              <Typography variant="body2" fontWeight={700}>{(orders * 100 / orderCount).toFixed(1)}%</Typography>
            </Stack>
          ))}
        </Stack>
      </Stack>
    </Card>
  );
}

export function ReportCharts({ data }: { data: ReportProfitData }) {
  const { totals, dailyProfit } = readCharts(data);
  return (
    <>
      <DailyProfit data={data} dailyProfit={dailyProfit} />
      <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", md: "1fr 1fr" } }}>
        <ChannelOrders totals={totals} />
        <ChannelMix totals={totals} orderCount={data.summary.orders} />
      </Box>
    </>
  );
}
