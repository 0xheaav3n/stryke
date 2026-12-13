-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_NewsSource" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "homepage" TEXT,
    "language" TEXT NOT NULL,
    "tier" TEXT NOT NULL,
    "publisher" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "notes" TEXT,
    "intervalMinutes" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'NEVER',
    "lastAttemptAt" DATETIME,
    "lastSuccessAt" DATETIME,
    "lastItemAt" DATETIME,
    "lastError" TEXT,
    "consecutiveFailures" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" DATETIME,
    "etag" TEXT,
    "lastModified" TEXT,
    "custom" BOOLEAN NOT NULL DEFAULT false,
    "userEdited" BOOLEAN NOT NULL DEFAULT false,
    "userDisabled" BOOLEAN NOT NULL DEFAULT false
);
INSERT INTO "new_NewsSource" ("consecutiveFailures", "enabled", "etag", "homepage", "id", "intervalMinutes", "kind", "language", "lastAttemptAt", "lastError", "lastItemAt", "lastModified", "lastSuccessAt", "name", "nextAttemptAt", "notes", "publisher", "status", "tier", "url") SELECT "consecutiveFailures", "enabled", "etag", "homepage", "id", "intervalMinutes", "kind", "language", "lastAttemptAt", "lastError", "lastItemAt", "lastModified", "lastSuccessAt", "name", "nextAttemptAt", "notes", "publisher", "status", "tier", "url" FROM "NewsSource";
DROP TABLE "NewsSource";
ALTER TABLE "new_NewsSource" RENAME TO "NewsSource";
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
