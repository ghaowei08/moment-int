import { Alert, Box, Button, Card, Container, Skeleton, Stack, Typography } from "@mui/material";
import { Link, useLocation } from "react-router-dom";
import { useListingDetail } from "../context/ListingDetailContext";
import { formatMyr } from "../helper/money";

export function ListingDetailPage() {
  const { data, error, notFound, loading, days, availableDays, selectedAllowance, selectedDays,
    selectedVariation, selectAllowance, selectDays, retry } = useListingDetail();
  const location = useLocation();
  const previousPage: unknown = location.state?.catalogPage;
  const catalogPath = typeof previousPage === "number" && Number.isSafeInteger(previousPage) && previousPage > 1
    ? `/listings?page=${previousPage}` : "/listings";
  const allowanceLabel = data?.allowanceOptions.find(option => option.key === selectedAllowance)?.label;

  return (
    <Container maxWidth="lg" sx={{ pt: { xs: 2.5, md: 3.5 }, pb: 6 }}>
      <Button component={Link} to={catalogPath} sx={{ mb: 2, px: 0 }}>← Back to plans</Button>
      {error && (
        <Alert severity={notFound ? "info" : "error"}
          action={!notFound && <Button onClick={retry} color="inherit" size="small">Retry</Button>}>
          {error}
        </Alert>
      )}
      {loading && <><Typography role="status" color="text.secondary">Loading the plan…</Typography><Skeleton variant="rounded" height={250} /></>}
      {data && (
        <Stack spacing={3}>
          <Box sx={{ p: { xs: 3, md: 4 }, color: "#fff", bgcolor: "#123638",
            backgroundImage: "linear-gradient(115deg, #123638 8%, #085b54 100%)", borderRadius: 2 }}>
            <Typography variant="body2" sx={{ color: "#d7eeeb", fontWeight: 650, mb: 0.5 }}>
              {data.productType === "DAILY_PACK" ? "Daily pass" : "Data plan"}
            </Typography>
            <Typography component="h1" sx={{ fontSize: { xs: 32, md: 44 }, fontWeight: 760, lineHeight: 1.15, letterSpacing: "-0.04em" }}>
              {data.destination} eSIM
            </Typography>
          </Box>

          <Box sx={{ display: "grid", alignItems: "start", gap: 2.5, gridTemplateColumns: { xs: "1fr", md: "2fr 1fr" } }}>
            <Card variant="outlined" sx={{ p: { xs: 2.5, md: 3.5 } }}>
              <Stack spacing={3}>
                <Box role="group" aria-labelledby="allowance-heading">
                  <Typography id="allowance-heading" component="h2" fontWeight={750} fontSize={19} sx={{ mb: 1.25 }}>Data allowance</Typography>
                  <Stack direction="row" flexWrap="wrap" gap={1}>
                    {data.allowanceOptions.map(option => (
                      <Button key={option.key} aria-pressed={selectedAllowance === option.key}
                        variant={selectedAllowance === option.key ? "contained" : "outlined"}
                        disableElevation onClick={() => selectAllowance(option.key)}>{option.label}</Button>
                    ))}
                  </Stack>
                </Box>
                <Box role="group" aria-labelledby="validity-heading">
                  <Typography id="validity-heading" component="h2" fontWeight={750} fontSize={19} sx={{ mb: 1.25 }}>Validity</Typography>
                  <Stack direction="row" flexWrap="wrap" gap={1}>
                    {days.map(day => (
                      <Button key={day} aria-pressed={selectedDays === day} disabled={!availableDays.has(day)}
                        variant={selectedDays === day ? "contained" : "outlined"}
                        disableElevation onClick={() => selectDays(day)}>{day} {day === 1 ? "day" : "days"}</Button>
                    ))}
                  </Stack>
                </Box>
              </Stack>
            </Card>

            <Card variant="outlined" sx={{ p: { xs: 2.5, md: 3.5 }, borderColor: "#accbc7", bgcolor: "#f0f8f6" }}>
              <Typography component="h2" fontWeight={750} fontSize={19} sx={{ mb: 1 }}>Selected price</Typography>
              <Box role="status">
                {selectedVariation ? (
                  <>
                    <Typography sx={{ color: "primary.main", fontSize: 32, fontWeight: 760, letterSpacing: "-0.04em" }}>
                      {formatMyr(selectedVariation.priceMyr)}
                    </Typography>
                    <Typography variant="body2" color="text.secondary">
                      {allowanceLabel} · {selectedVariation.days} {selectedVariation.days === 1 ? "day" : "days"}
                    </Typography>
                  </>
                ) : <Typography color="text.secondary">Select data and validity to see the price.</Typography>}
              </Box>
            </Card>
          </Box>
        </Stack>
      )}
    </Container>
  );
}
