import { Body, Controller, Get, Param, Patch, UseGuards } from "@nestjs/common";
import {
  ApiBadRequestResponse, ApiBearerAuth, ApiBody, ApiConflictResponse, ApiNotFoundResponse, ApiOkResponse,
  ApiOperation, ApiParam, ApiTags, ApiUnauthorizedResponse,
} from "@nestjs/swagger";
import { priceOverride, priceView } from "../openapi/api.schemas";
import { checkoutBearer } from "../openapi/swagger";
import { CheckoutGuard } from "../../libs/guard/checkout.guard";
import { PricingService } from "./pricing.service";

@Controller("listing-details/:id/price")
@UseGuards(CheckoutGuard)
@ApiTags("Pricing")
@ApiBearerAuth(checkoutBearer)
@ApiParam({ name: "id", description: "Internal ListingDetail ID for the channel SKU." })
@ApiUnauthorizedResponse({ description: "Missing or invalid checkout bearer token." })
@ApiNotFoundResponse({ description: "Listing detail not found." })
export class PricingController {
  constructor(private readonly pricing: PricingService) {}

  @Get()
  @ApiOperation({ summary: "Read the effective listing price and sync state" })
  @ApiOkResponse({ schema: priceView })
  read(@Param("id") id: string) {
    return this.pricing.read(id);
  }

  @Patch()
  @ApiOperation({ summary: "Set or clear a listing price override" })
  @ApiBody({
    schema: priceOverride,
    examples: {
      set: { summary: "Set the price in MYR", value: { overridePriceMyr: "12.50" } },
      clear: { summary: "Restore the base price", value: { overridePriceMyr: null } },
    },
  })
  @ApiOkResponse({ description: "Price and current sync state, including failed syncs that can be retried.", schema: priceView })
  @ApiBadRequestResponse({ description: "Invalid price override." })
  @ApiConflictResponse({ description: "Shopee price range exceeds 7×, or the listing has an outstanding price update." })
  change(@Param("id") id: string, @Body() body: unknown) {
    return this.pricing.change(id, body);
  }
}
