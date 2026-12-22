import {
  Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Divider, Paper, Stack, Typography,
} from "@mui/material";
import { useRef, useState } from "react";
import { CheckoutError, payWithMock, type CheckoutPayment } from "../api/checkout.api";
import { listingName } from "../helper/listing-name";
import { formatMyr } from "../helper/money";
import type { WebsitePlan } from "../interface/listing.interface";
import { CheckoutOrder, type StorefrontReceipt } from "./CheckoutOrder";

const receiptKey = "travel-esim:last-website-order";

function readReceipt(): StorefrontReceipt | null {
  try {
    const receipt = sessionStorage.getItem(receiptKey);
    return receipt ? JSON.parse(receipt) as StorefrontReceipt : null;
  } catch {
    return null;
  }
}

function planDetails(plan: WebsitePlan) {
  return `${plan.allowanceLabel} · ${plan.days} ${plan.days === 1 ? "day" : "days"}`;
}

export function CatalogCheckout({ plans, onRemove, onComplete, onRefreshCatalog }: {
  plans: WebsitePlan[];
  onRemove: (id: string) => void;
  onComplete: () => void;
  onRefreshCatalog: () => void;
}) {
  const [dialog, setDialog] = useState<"review" | "receipt" | null>(null);
  const [receipt, setReceipt] = useState(readReceipt);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<{ message: string; refresh: boolean } | null>(null);
  const pending = useRef<{ key: string; payment: CheckoutPayment } | null>(null);
  const totalCents = plans.reduce((sum, plan) => sum + Math.round(Number(plan.priceMyr) * 100), 0);
  const total = (totalCents / 100).toFixed(2);
  const review = dialog === "review";

  async function submit() {
    if (!plans.length || submitting) return;
    setError(null);
    setSubmitting(true);
    try {
      const items = plans.map(({ sellerSku }) => ({ sellerSku, quantity: 1 }))
        .sort((a, b) => a.sellerSku.localeCompare(b.sellerSku));
      const key = JSON.stringify({ total, items });
      if (pending.current?.key !== key) {
        pending.current = { key, payment: {
          checkoutId: `web-${crypto.randomUUID()}`, buyerToken: crypto.randomUUID(), paidAmountMyr: total, items,
        } };
      }
      const result = await payWithMock(pending.current.payment);
      const nextReceipt = { ...result, planNames: Object.fromEntries(plans.map(plan => [
        plan.sellerSku, `${listingName(plan)} · ${planDetails(plan)}`,
      ])) };
      try {
        sessionStorage.setItem(receiptKey, JSON.stringify(nextReceipt));
      } catch {
        // The receipt stays available in memory when browser storage is disabled.
      }
      pending.current = null;
      setReceipt(nextReceipt);
      onComplete();
      setDialog("receipt");
    } catch (cause) {
      setError({
        message: cause instanceof CheckoutError ? cause.message : "Checkout could not be confirmed. Try again.",
        refresh: cause instanceof CheckoutError && cause.status === 400,
      });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      {(plans.length > 0 || receipt) && (
        <Paper variant="outlined" sx={{
          position: "sticky", bottom: 12, zIndex: 1, px: { xs: 1.5, sm: 2 }, py: 1.25,
          boxShadow: "0 5px 22px rgba(23, 37, 43, .12)",
        }}>
          <Stack direction="row" gap={1} alignItems="center" justifyContent="space-between" flexWrap="wrap">
            {plans.length > 0 ? (
              <>
                <Box aria-live="polite">
                  <Typography variant="body2" color="text.secondary">
                    {plans.length} {plans.length === 1 ? "plan" : "plans"} selected
                  </Typography>
                  <Typography fontWeight={750} color="primary.main" fontSize={22}>{formatMyr(total)}</Typography>
                </Box>
                <Button variant="contained" onClick={() => setDialog("review")}>Checkout</Button>
              </>
            ) : (
              <Button onClick={() => setDialog("receipt")}>View latest order</Button>
            )}
          </Stack>
        </Paper>
      )}
      <Dialog open={dialog !== null} onClose={() => { if (!submitting) setDialog(null); }}
        fullWidth maxWidth="sm" aria-labelledby="checkout-title">
        <DialogTitle id="checkout-title">{review ? "Checkout" : "Your order"}</DialogTitle>
        <DialogContent dividers>
          {review ? (
            <Stack spacing={1.5}>
              {plans.length === 0 && <Typography variant="body2">Select a plan to continue.</Typography>}
              {plans.map(plan => (
                <Stack key={plan.id} direction="row" gap={1} justifyContent="space-between">
                  <Box>
                    <Typography variant="subtitle2">{listingName(plan)}</Typography>
                    <Typography variant="body2" color="text.secondary">{planDetails(plan)}</Typography>
                  </Box>
                  <Box sx={{ textAlign: "right", flexShrink: 0 }}>
                    <Typography fontWeight={650}>{formatMyr(plan.priceMyr)}</Typography>
                    <Button size="small" disabled={submitting} onClick={() => { setError(null); onRemove(plan.id); }}
                      aria-label={`Remove ${listingName(plan)}, ${planDetails(plan)}`}>
                      Remove
                    </Button>
                  </Box>
                </Stack>
              ))}
              <Divider />
              <Stack direction="row" justifyContent="space-between" gap={1}>
                <Typography fontWeight={750}>Total</Typography>
                <Typography fontWeight={750}>{formatMyr(total)}</Typography>
              </Stack>
              <Typography variant="body2" color="text.secondary">Mock payment. No money will be charged.</Typography>
              {error && <Alert severity="error" action={error.refresh && (
                <Button color="inherit" size="small" onClick={() => {
                  setError(null);
                  setDialog(null);
                  onRefreshCatalog();
                }}>Refresh catalog</Button>
              )}>{error.message}</Alert>}
            </Stack>
          ) : receipt && dialog === "receipt" && <CheckoutOrder key={receipt.id} receipt={receipt} />}
        </DialogContent>
        <DialogActions>
          <Button disabled={submitting} onClick={() => setDialog(null)}>{review ? "Keep shopping" : "Done"}</Button>
          {review && (
            <Button variant="contained" disabled={submitting || plans.length === 0 || error?.refresh} onClick={submit}>
              {submitting ? "Processing…" : "Pay with mock"}
            </Button>
          )}
        </DialogActions>
      </Dialog>
    </>
  );
}
