DROP INDEX "RefundUnit_esimUnitId_key";
CREATE INDEX "RefundUnit_esimUnitId_idx" ON "RefundUnit"("esimUnitId");
