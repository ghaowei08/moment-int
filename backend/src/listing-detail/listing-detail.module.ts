import { Module } from "@nestjs/common";
import { ListingDetailService } from "./listing-detail.service";

@Module({
  providers: [ListingDetailService],
  exports: [ListingDetailService],
})
export class ListingDetailModule {}
