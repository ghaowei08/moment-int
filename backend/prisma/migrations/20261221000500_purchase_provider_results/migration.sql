ALTER TABLE "EsimUnit" ADD COLUMN "providerErrorCode" TEXT;
ALTER TABLE "EsimUnit" ADD COLUMN "providerErrorMessage" TEXT;

CREATE TABLE "PurchaseProviderEvent" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "idempotencyKey" TEXT NOT NULL,
    "channelOrderNo" TEXT,
    "providerOrderNo" TEXT,
    "code" TEXT NOT NULL,
    "message" TEXT,
    "iccid" TEXT,
    "lpaPayload" TEXT,
    "receivedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX "PurchaseProviderEvent_idempotencyKey_receivedAt_idx" ON "PurchaseProviderEvent"("idempotencyKey", "receivedAt");
