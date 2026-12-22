import { Alert, Box, Button, CircularProgress, Stack, Tab, Tabs, Typography } from "@mui/material";
import { QRCodeSVG } from "qrcode.react";
import { useEffect, useId, useState } from "react";
import { readWebsiteOrder, type CheckoutReceipt, type WebsiteOrder } from "../api/checkout.api";
import { formatMyr } from "../helper/money";

const waitingStates = new Set(["NEW", "SUBMITTING", "WAITING_PROVIDER"]);

export type StorefrontReceipt = CheckoutReceipt & { planNames: Record<string, string> };

export function CheckoutOrder({ receipt }: { receipt: StorefrontReceipt }) {
  const [order, setOrder] = useState<WebsiteOrder>();
  const [status, setStatus] = useState<"loading" | "ready" | "waiting" | "error">("loading");
  const [attempt, setAttempt] = useState(0);
  const [selectedUnitId, setSelectedUnitId] = useState<string>();
  const tabsId = useId();
  const units = order?.items.flatMap(item => item.units.map(unit => ({
    ...unit,
    name: receipt.planNames[item.sellerSku] ?? item.sellerSku,
  }))) ?? [];
  const selected = units.find(unit => unit.id === selectedUnitId) ?? units[0];
  const hasTabs = units.length > 1;
  const activationCode = selected?.procurementState === "ISSUED" && selected.qrAccessState === "OPEN"
    ? selected.lpa
    : undefined;

  useEffect(() => {
    const controller = new AbortController();
    const deadline = Date.now() + 60_000;
    let timer: number | undefined;

    async function refresh() {
      try {
        const data = await readWebsiteOrder(receipt, AbortSignal.any([controller.signal, AbortSignal.timeout(8_000)]));
        if (controller.signal.aborted) return;
        setOrder(data);
        const waiting = data.items.some(item => item.units.some(unit => waitingStates.has(unit.procurementState)));
        setStatus(waiting ? "waiting" : "ready");
        if (waiting && Date.now() < deadline) timer = window.setTimeout(refresh, 2_000);
      } catch {
        if (controller.signal.aborted) return;
        setOrder(undefined);
        setStatus("error");
        if (Date.now() < deadline) timer = window.setTimeout(refresh, 2_000);
      }
    }

    void refresh();
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [receipt, attempt]);

  return (
    <Stack spacing={1.5}>
      <Alert severity="success">{order
        ? `Order placed. Mock payment completed for ${formatMyr(order.paidAmountMyr)}.`
        : "Order placed. Mock payment completed."}</Alert>
      <Typography variant="body2" color="text.secondary" sx={{ overflowWrap: "anywhere" }}>Order {receipt.id}</Typography>
      {hasTabs && selected && (
        <Tabs value={selected.id} onChange={(_, id: string) => setSelectedUnitId(id)}
          variant="scrollable" scrollButtons="auto" allowScrollButtonsMobile aria-label="eSIMs in this order">
          {units.map((unit, index) => (
            <Tab key={unit.id} value={unit.id} label={`eSIM ${index + 1}`}
              id={`${tabsId}-tab-${unit.id}`} aria-controls={`${tabsId}-panel-${unit.id}`} />
          ))}
        </Tabs>
      )}
      {selected ? (
        <Stack key={selected.id} role={hasTabs ? "tabpanel" : undefined}
          id={hasTabs ? `${tabsId}-panel-${selected.id}` : undefined}
          aria-labelledby={hasTabs ? `${tabsId}-tab-${selected.id}` : undefined}
          spacing={1.5} alignItems="center" sx={{ p: 2, border: 1, borderColor: "divider", borderRadius: 1 }}>
          <Typography variant="subtitle2" textAlign="center">{selected.name}</Typography>
          {activationCode ? (
            <Box sx={{ width: "100%", maxWidth: 224, "& svg": { display: "block", width: "100%", height: "auto" } }}>
              <QRCodeSVG value={activationCode} size={224} marginSize={4} level="M"
                role="img" title="eSIM activation QR code" />
            </Box>
          ) : selected.qrAccessState !== "OPEN" ? (
            <Typography variant="body2" color="text.secondary">Activation QR code unavailable.</Typography>
          ) : waitingStates.has(selected.procurementState) ? (
            <Stack role="status" direction="row" spacing={1.5} alignItems="center">
              <CircularProgress size={18} aria-hidden />
              <Typography variant="body2">Preparing this eSIM…</Typography>
            </Stack>
          ) : (
            <Alert severity="warning">The supplier could not issue an activation QR code for this eSIM.</Alert>
          )}
        </Stack>
      ) : status === "loading" && <Typography role="status" variant="body2">Loading eSIMs…</Typography>}
      {status === "error" && <Alert severity="warning">Could not load the latest eSIM status.</Alert>}
      {(status === "waiting" || status === "error") && (
        <Button onClick={() => { setStatus("loading"); setAttempt(value => value + 1); }} sx={{ alignSelf: "start" }}>
          Refresh eSIM status
        </Button>
      )}
    </Stack>
  );
}
