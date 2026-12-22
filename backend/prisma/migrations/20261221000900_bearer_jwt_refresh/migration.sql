ALTER TABLE "AuthSession" RENAME COLUMN "tokenHash" TO "id";
ALTER TABLE "AuthSession" ADD COLUMN "revokedAt" DATETIME;

CREATE TABLE "AuthRefreshToken" (
    "tokenHash" TEXT NOT NULL PRIMARY KEY,
    "sessionId" TEXT NOT NULL,
    "usedAt" DATETIME,
    CONSTRAINT "AuthRefreshToken_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "AuthSession" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "AuthRefreshToken_sessionId_idx" ON "AuthRefreshToken"("sessionId");
