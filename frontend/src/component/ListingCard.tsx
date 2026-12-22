import { Box, Card, CardActionArea, Stack, Typography } from "@mui/material";
import { listingName } from "../helper/listing-name";
import { formatMyr } from "../helper/money";
import type { WebsitePlan } from "../interface/listing.interface";

export function ListingCard({ plan, selected, onToggle }: {
  plan: WebsitePlan; selected: boolean; onToggle: () => void;
}) {
  const name = listingName(plan);
  const type = plan.productType === "DAILY_PACK" ? "Daily Pass" : "Data Plan";
  const duration = `${plan.days} ${plan.days === 1 ? "day" : "days"}`;
  const price = formatMyr(plan.priceMyr);
  return (
    <Card component="article" variant="outlined" sx={{
      borderColor: selected ? "primary.main" : "divider",
      bgcolor: selected ? "#edf7f5" : "background.paper",
      boxShadow: selected ? "inset 0 0 0 1px #075957" : undefined,
    }}>
      <CardActionArea
        type="button"
        onClick={onToggle}
        aria-pressed={selected}
        aria-label={`${name}, ${plan.allowanceLabel}, ${duration}, ${price}`}
        sx={{ px: 2.25, py: 1.25, height: "100%" }}
      >
        <Stack spacing={0.5}>
          <Stack direction="row" gap={1} justifyContent="space-between" alignItems="flex-start">
            <Typography component="h2" fontSize={17} fontWeight={750} lineHeight={1.3}>{plan.destination}</Typography>
            <Box aria-hidden sx={{
              display: "grid", placeItems: "center", width: 20, height: 20, flex: "0 0 20px",
              border: 1, borderColor: selected ? "primary.main" : "text.secondary", borderRadius: "5px",
              bgcolor: selected ? "primary.main" : "transparent", color: "primary.contrastText",
              fontSize: 14, fontWeight: 750,
            }}>
              {selected && "✓"}
            </Box>
          </Stack>
          <Typography variant="body2" color="text.secondary">{type} · {duration}</Typography>
          <Stack direction="row" gap={1} alignItems="baseline" justifyContent="space-between" flexWrap="wrap">
            <Typography variant="body2" fontWeight={650}>{plan.allowanceLabel}</Typography>
            <Typography color="primary.main" fontSize={21} fontWeight={750} sx={{ whiteSpace: "nowrap" }}>{price}</Typography>
          </Stack>
        </Stack>
      </CardActionArea>
    </Card>
  );
}
