import { Card, CardActionArea, Stack, Typography } from "@mui/material";
import { Link } from "react-router-dom";
import { listingName } from "../helper/listing-name";
import { formatMyr } from "../helper/money";
import type { WebsitePlan } from "../interface/listing.interface";

export function ListingCard({ plan, catalogSearch }: { plan: WebsitePlan; catalogSearch: string }) {
  const name = listingName(plan);
  const type = plan.productType === "DAILY_PACK" ? "Daily Pass" : "Data Plan";
  const duration = `${plan.days} ${plan.days === 1 ? "day" : "days"}`;
  const price = formatMyr(plan.priceMyr);
  const selection = new URLSearchParams({ allowance: plan.allowanceKey, days: String(plan.days) });
  return (
    <Card component="article" variant="outlined">
      <CardActionArea
        component={Link}
        to={`/listings/${encodeURIComponent(plan.listingId)}?${selection}`}
        state={{ catalogSearch }}
        aria-label={`View ${name}, ${plan.allowanceLabel}, ${duration}, ${price}`}
        sx={{ px: 2.25, py: 1.25, height: "100%" }}
      >
        <Stack spacing={0.5}>
          <Typography component="h2" fontSize={17} fontWeight={750} lineHeight={1.3}>{plan.destination}</Typography>
          <Typography variant="body2" color="text.secondary">{type}</Typography>
          <Stack direction="row" gap={1} alignItems="baseline" justifyContent="space-between" flexWrap="wrap">
            <Typography variant="body2" fontWeight={650}>{plan.allowanceLabel}</Typography>
            <Typography color="primary.main" fontSize={21} fontWeight={750} sx={{ whiteSpace: "nowrap" }}>{price}</Typography>
          </Stack>
        </Stack>
      </CardActionArea>
    </Card>
  );
}
