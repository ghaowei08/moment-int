import { Body, Controller, Get, Param, Patch, UseGuards } from "@nestjs/common";
import { CheckoutGuard } from "../../libs/guard/checkout.guard";
import { PricingService } from "./pricing.service";

@Controller("listing-details/:id/price")
@UseGuards(CheckoutGuard)
export class PricingController {
  constructor(private readonly pricing: PricingService) {}

  @Get()
  read(@Param("id") id: string) {
    return this.pricing.read(id);
  }

  @Patch()
  change(@Param("id") id: string, @Body() body: unknown) {
    return this.pricing.change(id, body);
  }
}
