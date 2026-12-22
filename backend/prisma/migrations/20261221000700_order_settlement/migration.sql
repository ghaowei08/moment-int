CREATE TABLE "SettlementSnapshot" (
    "orderId" TEXT NOT NULL PRIMARY KEY,
    "source" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "confirmed" BOOLEAN NOT NULL,
    "sourceAmountMyr" DECIMAL NOT NULL,
    "coveredRefunds" JSONB NOT NULL,
    "evidence" JSONB NOT NULL,
    "evidenceKey" TEXT NOT NULL,
    "recordedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SettlementSnapshot_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
