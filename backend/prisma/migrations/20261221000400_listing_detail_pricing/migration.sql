-- CreateTable
CREATE TABLE "PricingChange" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "listingId" TEXT NOT NULL,
    "listingDetailId" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "targetPriceMyr" DECIMAL NOT NULL,
    "state" TEXT NOT NULL DEFAULT 'PENDING',
    "error" TEXT,
    "syncedAt" DATETIME,
    CONSTRAINT "PricingChange_listingId_fkey" FOREIGN KEY ("listingId") REFERENCES "Listing" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "PricingChange_listingDetailId_fkey" FOREIGN KEY ("listingDetailId") REFERENCES "ListingVariant" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "PricingMarketplacePrice" (
    "listingDetailId" TEXT NOT NULL PRIMARY KEY,
    "channel" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "priceMyr" DECIMAL NOT NULL,
    CONSTRAINT "PricingMarketplacePrice_listingDetailId_fkey" FOREIGN KEY ("listingDetailId") REFERENCES "ListingVariant" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "PricingChange_listingDetailId_revision_idx" ON "PricingChange"("listingDetailId", "revision");

-- CreateIndex
CREATE INDEX "PricingChange_listingId_state_idx" ON "PricingChange"("listingId", "state");

-- CreateIndex
CREATE UNIQUE INDEX "PricingChange_listingId_revision_key" ON "PricingChange"("listingId", "revision");

