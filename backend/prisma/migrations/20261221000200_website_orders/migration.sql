-- CreateTable
CREATE TABLE "Order" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "channel" TEXT NOT NULL,
    "externalOrderId" TEXT NOT NULL,
    "checkoutSnapshot" TEXT NOT NULL,
    "deliveryCredentialHash" TEXT NOT NULL,
    "paidAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "buyerPaidMyr" DECIMAL NOT NULL
);

-- CreateTable
CREATE TABLE "OrderItem" (
    "id" TEXT NOT NULL PRIMARY KEY,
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

-- CreateTable
CREATE TABLE "EsimUnit" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "orderItemId" TEXT NOT NULL,
    "unitNo" INTEGER NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "providerReference" TEXT NOT NULL,
    "providerOrderNo" TEXT,
    "iccid" TEXT,
    "lpaPayload" TEXT,
    "procurementState" TEXT NOT NULL DEFAULT 'NEW',
    "qrAccessState" TEXT NOT NULL DEFAULT 'OPEN',
    "costUsdSnapshot" DECIMAL,
    "fxUsdToMyr" DECIMAL,
    "submittedAt" DATETIME,
    "issuedAt" DATETIME,
    CONSTRAINT "EsimUnit_orderItemId_fkey" FOREIGN KEY ("orderItemId") REFERENCES "OrderItem" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "RefundCase" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "orderId" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "RefundCase_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "RefundUnit" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "refundCaseId" TEXT NOT NULL,
    "esimUnitId" TEXT NOT NULL,
    "buyerRefundState" TEXT NOT NULL DEFAULT 'REQUESTED',
    "buyerPaidBackMyr" DECIMAL,
    "buyerPaidBackAt" DATETIME,
    "providerCreditUsd" DECIMAL,
    CONSTRAINT "RefundUnit_refundCaseId_fkey" FOREIGN KEY ("refundCaseId") REFERENCES "RefundCase" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "RefundUnit_esimUnitId_fkey" FOREIGN KEY ("esimUnitId") REFERENCES "EsimUnit" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "MockProviderPurchase" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "idempotencyKey" TEXT NOT NULL,
    "channelOrderNo" TEXT NOT NULL,
    "productCode" TEXT NOT NULL,
    "readyAt" DATETIME NOT NULL,
    "processedAt" DATETIME
);

-- CreateIndex
CREATE UNIQUE INDEX "Order_channel_externalOrderId_key" ON "Order"("channel", "externalOrderId");

-- CreateIndex
CREATE UNIQUE INDEX "OrderItem_orderId_sellerSkuSnapshot_key" ON "OrderItem"("orderId", "sellerSkuSnapshot");

-- CreateIndex
CREATE UNIQUE INDEX "EsimUnit_idempotencyKey_key" ON "EsimUnit"("idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "EsimUnit_providerReference_key" ON "EsimUnit"("providerReference");

-- CreateIndex
CREATE UNIQUE INDEX "EsimUnit_providerOrderNo_key" ON "EsimUnit"("providerOrderNo");

-- CreateIndex
CREATE UNIQUE INDEX "EsimUnit_iccid_key" ON "EsimUnit"("iccid");

-- CreateIndex
CREATE INDEX "EsimUnit_procurementState_qrAccessState_idx" ON "EsimUnit"("procurementState", "qrAccessState");

-- CreateIndex
CREATE UNIQUE INDEX "EsimUnit_orderItemId_unitNo_key" ON "EsimUnit"("orderItemId", "unitNo");

-- CreateIndex
CREATE UNIQUE INDEX "RefundCase_orderId_requestId_key" ON "RefundCase"("orderId", "requestId");

-- CreateIndex
CREATE UNIQUE INDEX "RefundUnit_refundCaseId_key" ON "RefundUnit"("refundCaseId");

-- CreateIndex
CREATE UNIQUE INDEX "RefundUnit_esimUnitId_key" ON "RefundUnit"("esimUnitId");

-- CreateIndex
CREATE UNIQUE INDEX "MockProviderPurchase_idempotencyKey_key" ON "MockProviderPurchase"("idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "MockProviderPurchase_channelOrderNo_key" ON "MockProviderPurchase"("channelOrderNo");

-- CreateIndex
CREATE INDEX "MockProviderPurchase_processedAt_readyAt_idx" ON "MockProviderPurchase"("processedAt", "readyAt");

