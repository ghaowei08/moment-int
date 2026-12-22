import { BadRequestException, Controller, Get, Param, Query } from "@nestjs/common";
import { ApiBadRequestResponse, ApiNotFoundResponse, ApiOkResponse, ApiOperation, ApiParam, ApiQuery, ApiTags } from "@nestjs/swagger";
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
@ApiTags("Listings")
export class ListingController {
  constructor(private readonly listings: ListingReadService) {}

  @Get()
  @ApiOperation({ summary: "Browse published website listings" })
  @ApiQuery({ name: "page", type: Number, required: false, example: 1 })
  @ApiQuery({ name: "pageSize", type: Number, required: false, example: 6 })
  @ApiOkResponse({ description: "A page of public listings with the total and starting price." })
  @ApiBadRequestResponse({ description: "Invalid page or page size." })
  list(@Query("page") page: unknown, @Query("pageSize") pageSize: unknown) {
    return this.listings.listPublic(
      pageNumber(page, "page", 1, Number.MAX_SAFE_INTEGER),
      pageNumber(pageSize, "pageSize", 6, 50),
    );
  }

  @Get("plans")
  @ApiOperation({ summary: "Browse individual website plans at their confirmed prices" })
  @ApiQuery({ name: "country", required: false, type: String, example: "CN" })
  @ApiQuery({ name: "type", required: false, enum: ["DAILY_PACK", "DATA_PACK"] })
  @ApiQuery({ name: "allowance", required: false, type: String, example: "1GB_PER_DAY" })
  @ApiQuery({ name: "days", required: false, type: Number, example: 5 })
  @ApiQuery({ name: "page", required: false, type: Number })
  @ApiQuery({ name: "pageSize", required: false, type: Number })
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
  @ApiOperation({ summary: "Read a published website listing and its sellable variations" })
  @ApiParam({ name: "listingId", description: "ID returned by the public catalog." })
  @ApiOkResponse({ description: "Available data allowances, durations and confirmed prices in MYR." })
  @ApiNotFoundResponse({ description: "The requested listing is unavailable." })
  read(@Param("listingId") listingId: string) {
    return this.listings.readPublic(listingId);
  }
}
