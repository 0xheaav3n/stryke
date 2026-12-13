-- AlterTable
ALTER TABLE "BankrollSettings" ADD COLUMN "configuredAt" DATETIME;

-- CreateTable
CREATE TABLE "AppState" (
    "key" TEXT NOT NULL PRIMARY KEY,
    "value" TEXT NOT NULL,
    "updatedAt" DATETIME NOT NULL
);
