import { Box, Stack, Typography } from "@mui/material";
import { Link } from "react-router-dom";

export function SiteBrand() {
  return (
    <Stack component={Link} to="/listings" direction="row" spacing={1.25} alignItems="center"
      sx={{ color: "text.primary", textDecoration: "none", width: "fit-content" }}>
      <Box aria-hidden sx={{ width: 29, height: 29, bgcolor: "primary.main", borderRadius: "8px", display: "grid", placeItems: "center" }}>
        <Box sx={{ width: 11, height: 15, border: "1.5px solid white", borderRadius: "3px", transform: "rotate(12deg)" }} />
      </Box>
      <Typography fontSize={18} fontWeight={750} letterSpacing="-0.035em">Travel eSIM</Typography>
    </Stack>
  );
}
