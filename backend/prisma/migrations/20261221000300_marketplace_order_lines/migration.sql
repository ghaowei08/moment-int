-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Order" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "channel" TEXT NOT NULL,
    "externalOrderId" TEXT NOT NULL,
    "checkoutSnapshot" TEXT NOT NULL,
    "deliveryCredentialHash" TEXT,
    "paidAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "buyerPaidMyr" DECIMAL NOT NULL
);
INSERT INTO "new_Order" ("buyerPaidMyr", "channel", "checkoutSnapshot", "deliveryCredentialHash", "externalOrderId", "id", "paidAt") SELECT "buyerPaidMyr", "channel", "checkoutSnapshot", "deliveryCredentialHash", "externalOrderId", "id", "paidAt" FROM "Order";
DROP TABLE "Order";
ALTER TABLE "new_Order" RENAME TO "Order";
CREATE UNIQUE INDEX "Order_channel_externalOrderId_key" ON "Order"("channel", "externalOrderId");
CREATE TABLE "new_OrderItem" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "externalLineId" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "variationId" TEXT NOT NULL,
    "productCodeSnapshot" TEXT NOT NULL,
    "productNameSnapshot" TEXT NOT NULL,
    "sellerSkuSnapshot" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unitPriceMyr" DECIMAL NOT NULL,
    "linePaidMyr" DECIMAL NOT NULL,
    CONSTRAINT "OrderItem_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "OrderItem_variationId_fkey" FOREIGN KEY ("variationId") REFERENCES "ListingVariant" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
-- Preserve the website line identity used before marketplace integration.
INSERT INTO "new_OrderItem" ("externalLineId", "id", "linePaidMyr", "orderId", "productCodeSnapshot", "productNameSnapshot", "quantity", "sellerSkuSnapshot", "unitPriceMyr", "variationId") SELECT "sellerSkuSnapshot", "id", "linePaidMyr", "orderId", "productCodeSnapshot", "productNameSnapshot", "quantity", "sellerSkuSnapshot", "unitPriceMyr", "variationId" FROM "OrderItem";
DROP TABLE "OrderItem";
ALTER TABLE "new_OrderItem" RENAME TO "OrderItem";
CREATE UNIQUE INDEX "OrderItem_orderId_externalLineId_key" ON "OrderItem"("orderId", "externalLineId");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
