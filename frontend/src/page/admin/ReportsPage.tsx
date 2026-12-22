import {
  Alert, Box, Button, Card, LinearProgress, Stack, Table, TableBody, TableCell,
  TableContainer, TableHead, TableRow, TextField, Typography,
} from "@mui/material";
import { useState, type FormEvent } from "react";
import { useProfitReport } from "../../context/ReportContext";
import { formatMyr } from "../../helper/money";

const channelNames = { WEBSITE: "Website", SHOPEE_MY: "Shopee MY", LAZADA_MY: "Lazada MY" };

export function ReportsPage() {
  const { data, error, loading, setRange, retry } = useProfitReport();
  const [from, setFrom] = useState<string>();
  const [to, setTo] = useState<string>();
  const fromInput = from ?? data?.from ?? "";
  const toInput = to ?? data?.to ?? "";
  const invalidRange = Boolean(fromInput && toInput && fromInput > toInput);

  function applyRange(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (invalidRange) return;
    setFrom(fromInput);
    setTo(toInput);
    setRange({ from: fromInput, to: toInput });
  }

  return (
    <Stack spacing={2.75}>
      <Box>
        <Typography component="h1" fontSize={{ xs: 32, md: 40 }} fontWeight={760} letterSpacing="-0.04em">Profit reports</Typography>
        <Typography color="text.secondary">By payment date and channel · Malaysia time</Typography>
      </Box>

      <Stack component="form" direction={{ xs: "column", sm: "row" }} spacing={1.5} onSubmit={applyRange}>
        <TextField label="From" type="date" size="small" value={fromInput} required
          onChange={event => setFrom(event.target.value)} slotProps={{ inputLabel: { shrink: true } }} />
        <TextField label="To" type="date" size="small" value={toInput} required error={invalidRange}
          onChange={event => setTo(event.target.value)} slotProps={{ inputLabel: { shrink: true } }} />
        <Button type="submit" variant="outlined" disabled={loading || invalidRange}>Apply dates</Button>
      </Stack>
      {invalidRange && <Alert severity="warning">The start date must be on or before the end date.</Alert>}
      {error && <Alert severity="error" action={<Button onClick={retry} color="inherit">Retry</Button>}>{error}</Alert>}
      {loading && <LinearProgress aria-label="Loading profit report" />}

      {data && (
        <>
          <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", sm: "repeat(3, 1fr)" } }}>
            {[
              { label: "Confirmed profit", value: data.summary.profitMyr === null ? "—" : formatMyr(data.summary.profitMyr) },
              { label: "Orders", value: data.summary.orders },
              { label: "Pending profit", value: data.summary.pendingOrders },
            ].map(({ label, value }) => (
              <Card key={label} variant="outlined" sx={{ p: 2.5 }}>
                <Typography color="text.secondary" variant="body2">{label}</Typography>
                <Typography fontSize={26} fontWeight={750} sx={{ mt: 0.5 }}>{value}</Typography>
              </Card>
            ))}
          </Box>
          {data.rows.length > 0 ? (
            <TableContainer component={Card} variant="outlined">
              <Table aria-label="Daily profit by channel" sx={{ minWidth: 560 }}>
                <TableHead>
                  <TableRow>
                    <TableCell>Date</TableCell><TableCell>Channel</TableCell>
                    <TableCell align="right">Orders</TableCell><TableCell align="right">Pending</TableCell>
                    <TableCell align="right">Profit (MYR)</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {data.rows.map(row => (
                    <TableRow key={`${row.day}:${row.channel}`}>
                      <TableCell component="th" scope="row">{row.day}</TableCell>
                      <TableCell>{channelNames[row.channel]}</TableCell>
                      <TableCell align="right">{row.orders}</TableCell>
                      <TableCell align="right">{row.pendingOrders}</TableCell>
                      <TableCell align="right">{row.profitMyr === null ? "—" : formatMyr(row.profitMyr)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          ) : <Alert severity="info">No orders in this date range.</Alert>}
        </>
      )}
    </Stack>
  );
}
