import { Box, Card, CardActionArea, Stack, Typography } from "@mui/material";
import { Link } from "react-router-dom";
import { formatMyr } from "../helper/money";
import type { ListingSummary } from "../interface/listing.interface";

export function ListingCard({ listing, catalogPage }: { listing: ListingSummary; catalogPage: number }) {
  const dayPass = listing.productType === "DAILY_PACK";
  return (
    <Card component="article" variant="outlined" sx={{ height: "100%", boxShadow: "0 8px 26px #12313e08" }}>
      <CardActionArea component={Link} to={`/listings/${encodeURIComponent(listing.id)}`} state={{ catalogPage }}
        aria-label={`View ${listing.destination} ${dayPass ? "daily pass" : "data plan"}`}
        sx={{ p: { xs: 2.5, md: 3 }, height: "100%" }}>
        <Stack spacing={2.25}>
          <Stack direction="row" gap={1} justifyContent="space-between" alignItems="center">
            <Box sx={{ px: 1.1, py: 0.45, bgcolor: dayPass ? "#e2f3ee" : "#edf1fa", color: dayPass ? "#11524d" : "#354775", borderRadius: 1.5 }}>
              <Typography fontSize={13} fontWeight={650}>{dayPass ? "Daily pass" : "Data plan"}</Typography>
            </Box>
            <Typography variant="caption" fontWeight={650} color="text.secondary">{listing.destinationKey.replace("+", " / ")}</Typography>
          </Stack>
          <Typography component="h2" fontSize={23} lineHeight={1.2} fontWeight={750} letterSpacing="-0.04em">
            {listing.destination}
          </Typography>
          <Stack direction="row" gap={1} justifyContent="space-between" alignItems="baseline" sx={{ borderTop: 1, borderColor: "divider", pt: 1.6 }}>
            <Typography color="text.secondary" variant="body2">{listing.variationCount} variations</Typography>
            <Typography color="primary.main" fontWeight={720}>From {formatMyr(listing.fromPriceMyr)}</Typography>
          </Stack>
        </Stack>
      </CardActionArea>
    </Card>
  );
}
