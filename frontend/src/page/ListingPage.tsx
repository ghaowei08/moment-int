import { Alert, Box, Button, Container, Pagination, Skeleton, Stack, Typography } from "@mui/material";
import { ListingCard } from "../component/ListingCard";
import { useListings } from "../context/ListingContext";

export function ListingPage() {
  const { data, error, loading, selectPage, retry } = useListings();
  const first = data ? (data.page - 1) * data.pageSize + 1 : 0;
  const last = data ? first + data.items.length - 1 : 0;
  const itemGrid = { display: "grid", gap: 2.25, gridTemplateColumns: { xs: "1fr", sm: "repeat(2, 1fr)", md: "repeat(3, 1fr)" } };

  return (
    <>
      <Box sx={{ bgcolor: "#123638", color: "#fff", backgroundImage: "linear-gradient(115deg, #123638 8%, #085b54 100%)" }}>
        <Container maxWidth="lg" sx={{ py: { xs: 5, md: 7 } }}>
          <Typography component="h1" sx={{ fontWeight: 760, fontSize: { xs: 35, md: 52 }, lineHeight: 1.08, letterSpacing: "-0.045em" }}>
            eSIM plans by destination
          </Typography>
          <Typography sx={{ color: "#d7eeeb", mt: 1.5, fontSize: { xs: 15, md: 17 } }}>
            Browse daily passes and fixed-data plans for your next trip.
          </Typography>
        </Container>
      </Box>

      <Container maxWidth="lg" sx={{ pt: 3.25, pb: 4.5 }}>
        {error && <Alert severity="error" action={<Button onClick={retry} color="inherit" size="small">Retry</Button>}>{error}</Alert>}
        {loading && (
          <>
            <Typography role="status" variant="body2" color="text.secondary" sx={{ mb: 2 }}>Loading plans…</Typography>
            <Box sx={itemGrid} aria-hidden>
              {Array.from({ length: 6 }, (_, index) => <Skeleton key={index} variant="rounded" height={182} />)}
            </Box>
          </>
        )}
        {data && data.total === 0 && <Alert severity="info">No plans are available at the moment.</Alert>}
        {data && data.total > 0 && (
          <Stack spacing={2.25}>
            <Typography variant="body2" role="status" color="text.secondary">
              Showing {first}–{last} of {data.total} plans
            </Typography>
            <Box sx={itemGrid}>
              {data.items.map(listing => <ListingCard key={listing.id} listing={listing} catalogPage={data.page} />)}
            </Box>
            {data.pageCount > 1 && (
              <Pagination
                aria-label="Catalog pages"
                page={data.page}
                count={data.pageCount}
                color="primary"
                onChange={(_, page) => selectPage(page)}
                sx={{ alignSelf: "center", pt: 0.75 }}
              />
            )}
          </Stack>
        )}
      </Container>
    </>
  );
}
