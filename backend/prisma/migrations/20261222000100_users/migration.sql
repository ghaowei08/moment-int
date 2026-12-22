ALTER TABLE "AuthAdmin" RENAME TO "users";
ALTER TABLE "users" DROP COLUMN "demo";
DROP INDEX "AuthAdmin_username_key";
CREATE UNIQUE INDEX "users_username_key" ON "users"("username");
