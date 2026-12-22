import { Module } from "@nestjs/common";
import { DatabaseModule } from "../database/database.module";
import { ListingDetailModule } from "../listing-detail/listing-detail.module";
import { ListingController } from "./listing.controller";
import { ListingService } from "./listing.service";

@Module({
  imports: [ListingDetailModule, DatabaseModule],
  controllers: [ListingController],
  providers: [ListingService],
  exports: [ListingService],
})
export class ListingModule {}
