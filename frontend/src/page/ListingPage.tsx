import { Alert, Box, Button, Container, Pagination, Skeleton, Stack, TextField, Typography } from "@mui/material";
import { useState } from "react";
import { CatalogCheckout } from "../component/CatalogCheckout";
import { ListingCard } from "../component/ListingCard";
import { useListings } from "../context/ListingContext";
import { plansPerPage, type PlanFilterKey, type WebsitePlan } from "../interface/listing.interface";

const itemGrid = {
  display: "grid",
  gap: 2,
  gridTemplateColumns: { xs: "1fr", sm: "repeat(2, minmax(0, 1fr))", md: "repeat(3, minmax(0, 1fr))" },
};

export function ListingPage() {
  const { data, error, loading, options, search, selectFilter, clearFilters, selectPage, retry } = useListings();
  const [selected, setSelected] = useState<Record<string, WebsitePlan>>({});
  const params = new URLSearchParams(search);
  const filters: { key: PlanFilterKey; label: string; choices: { key: string; label: string }[] }[] = [
    { key: "country", label: "Country", choices: options?.countries ?? [] },
    { key: "type", label: "Type", choices: options?.types.map(type => ({
      key: type, label: type === "DAILY_PACK" ? "Daily Pass" : "Data Plan",
    })) ?? [] },
    { key: "allowance", label: "Data Allowance", choices: options?.allowances ?? [] },
    { key: "days", label: "Days", choices: options?.days.map(days => ({
      key: String(days), label: `${days} ${days === 1 ? "day" : "days"}`,
    })) ?? [] },
  ];

  function removePlan(id: string) {
    setSelected(previous => {
      const next = { ...previous };
      delete next[id];
      return next;
    });
  }

  function togglePlan(plan: WebsitePlan) {
    if (selected[plan.id]) removePlan(plan.id);
    else setSelected(previous => ({ ...previous, [plan.id]: plan }));
  }

  return (
    <Container maxWidth="lg" sx={{ py: { xs: 2, md: 3 } }}>
      <Stack spacing={2.25}>
        <Box role="group" aria-label="Filter plans" sx={{
          display: "grid", gap: 1.5, gridTemplateColumns: { xs: "repeat(2, minmax(0, 1fr))", md: "repeat(4, minmax(0, 1fr))" },
        }}>
          {filters.map(({ key, label, choices }) => {
            const value = params.get(key) ?? "";
            return (
              <TextField key={key} id={`plan-filter-${key}`} select size="small" label={label} value={value}
                disabled={!options || loading}
                slotProps={{ select: { native: true }, inputLabel: { shrink: true } }}
                onChange={event => selectFilter(key, event.target.value)}
                sx={{ bgcolor: "background.paper" }}>
                <option value="">Any</option>
                {value && !choices.some(choice => choice.key === value) && <option value={value}>{value}</option>}
                {choices.map(choice => <option key={choice.key} value={choice.key}>{choice.label}</option>)}
              </TextField>
            );
          })}
        </Box>
        {error && <Alert severity="error" action={<Button onClick={retry} color="inherit" size="small">Retry</Button>}>{error}</Alert>}
        {loading && (
          <>
            <Typography role="status" variant="body2" color="text.secondary">Loading plans…</Typography>
            <Box sx={itemGrid} aria-hidden>
              {Array.from({ length: plansPerPage }, (_, index) => <Skeleton key={index} variant="rounded" height={94} />)}
            </Box>
          </>
        )}
        {data?.total === 0 && (
          <Alert severity="info" action={<Button onClick={clearFilters} color="inherit" size="small">Clear filters</Button>}>
            No plans match these filters.
          </Alert>
        )}
        {data && data.total > 0 && (
          <>
            <Box sx={itemGrid}>
              {data.items.map(plan => (
                <ListingCard key={plan.id} plan={plan} selected={Boolean(selected[plan.id])} onToggle={() => togglePlan(plan)} />
              ))}
            </Box>
            {data.pageCount > 1 && (
              <Pagination aria-label="Catalog pages" page={data.page} count={data.pageCount}
                color="primary" onChange={(_, page) => selectPage(page)} sx={{ alignSelf: "center" }} />
            )}
          </>
        )}
        <CatalogCheckout plans={Object.values(selected)} onRemove={removePlan}
          onComplete={() => setSelected({})}
          onRefreshCatalog={() => { setSelected({}); retry(); }}
        />
      </Stack>
    </Container>
  );
}
