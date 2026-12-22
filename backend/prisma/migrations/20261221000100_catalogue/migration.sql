-- CreateTable
CREATE TABLE "ProviderProduct" (
    "productCode" TEXT NOT NULL PRIMARY KEY,
    "productName" TEXT NOT NULL,
    "destinationKey" TEXT NOT NULL,
    "countryCodes" JSONB NOT NULL,
    "productType" TEXT NOT NULL,
    "allowanceKey" TEXT NOT NULL,
    "usageDays" INTEGER NOT NULL,
    "validityDays" INTEGER NOT NULL,
    "activationType" TEXT NOT NULL,
    "netCostUsd" DECIMAL NOT NULL,
    "ruleDescription" TEXT,
    "isOnSale" BOOLEAN NOT NULL DEFAULT true,
    "syncedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "Listing" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "channel" TEXT NOT NULL,
    "listingKey" TEXT NOT NULL,
    "destinationKey" TEXT NOT NULL,
    "productType" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "externalListingId" TEXT,
    "state" TEXT NOT NULL,
    "priceRevision" INTEGER NOT NULL DEFAULT 0
);

-- CreateTable
CREATE TABLE "ListingVariant" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "listingId" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "productCode" TEXT NOT NULL,
    "allowanceKey" TEXT NOT NULL,
    "usageDays" INTEGER NOT NULL,
    "sellerSku" TEXT NOT NULL,
    "externalVariantId" TEXT,
    "basePriceMyr" DECIMAL NOT NULL,
    "overridePriceMyr" DECIMAL,
    "confirmedPriceMyr" DECIMAL,
    "priceConfirmedAt" DATETIME,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    CONSTRAINT "ListingVariant_listingId_channel_fkey" FOREIGN KEY ("listingId", "channel") REFERENCES "Listing" ("id", "channel") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "ListingVariant_productCode_fkey" FOREIGN KEY ("productCode") REFERENCES "ProviderProduct" ("productCode") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "PricingConfig" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "version" INTEGER NOT NULL DEFAULT 1,
    "markupMultiplier" DECIMAL NOT NULL,
    "usdToMyrRate" DECIMAL NOT NULL,
    "updatedAt" DATETIME NOT NULL
);

-- CreateIndex
CREATE INDEX "ProviderProduct_destinationKey_productType_isOnSale_idx" ON "ProviderProduct"("destinationKey", "productType", "isOnSale");

-- CreateIndex
CREATE UNIQUE INDEX "Listing_channel_listingKey_key" ON "Listing"("channel", "listingKey");

-- CreateIndex
CREATE UNIQUE INDEX "Listing_channel_externalListingId_key" ON "Listing"("channel", "externalListingId");

-- CreateIndex
CREATE UNIQUE INDEX "Listing_id_channel_key" ON "Listing"("id", "channel");

-- CreateIndex
CREATE UNIQUE INDEX "ListingVariant_sellerSku_key" ON "ListingVariant"("sellerSku");

-- CreateIndex
CREATE UNIQUE INDEX "ListingVariant_listingId_allowanceKey_usageDays_key" ON "ListingVariant"("listingId", "allowanceKey", "usageDays");

-- CreateIndex
CREATE UNIQUE INDEX "ListingVariant_listingId_externalVariantId_key" ON "ListingVariant"("listingId", "externalVariantId");

-- CreateIndex
CREATE UNIQUE INDEX "ListingVariant_channel_productCode_key" ON "ListingVariant"("channel", "productCode");

