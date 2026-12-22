import { BadRequestException, Controller, Get, Param, Query } from "@nestjs/common";
import { ListingReadService } from "./listing-read.service";

function pageNumber(value: unknown, field: string, fallback: number, maximum: number): number {
  if (value === undefined) return fallback;
  const parsed = typeof value === "string" && /^\d+$/.test(value) ? Number(value) : NaN;
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > maximum) {
    throw new BadRequestException(field + " must be an integer between 1 and " + maximum);
  }
  return parsed;
}

@Controller("listings")
export class ListingController {
  constructor(private readonly listings: ListingReadService) {}

  @Get()
  list(@Query("page") page: unknown, @Query("pageSize") pageSize: unknown) {
    return this.listings.listPublic(
      pageNumber(page, "page", 1, Number.MAX_SAFE_INTEGER),
      pageNumber(pageSize, "pageSize", 6, 50),
    );
  }

  @Get("plans")
  listPlans(
    @Query("country") country: unknown, @Query("type") type: unknown,
    @Query("allowance") allowance: unknown, @Query("days") days: unknown,
    @Query("page") page: unknown, @Query("pageSize") pageSize: unknown,
  ) {
    if (type !== undefined && type !== "DAILY_PACK" && type !== "DATA_PACK") {
      throw new BadRequestException("Invalid plan type");
    }
    if ((country !== undefined && typeof country !== "string") ||
        (allowance !== undefined && typeof allowance !== "string")) {
      throw new BadRequestException("Country and allowance must be strings");
    }
    return this.listings.listPlans(
      pageNumber(page, "page", 1, Number.MAX_SAFE_INTEGER),
      pageNumber(pageSize, "pageSize", 6, 50),
      { country, type, allowance, days: days === undefined ? undefined : pageNumber(days, "days", 1, 2_147_483_647) },
    );
  }

  @Get(":listingId")
  read(@Param("listingId") listingId: string) {
    return this.listings.readPublic(listingId);
  }
}
