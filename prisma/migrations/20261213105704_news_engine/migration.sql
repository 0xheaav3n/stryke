-- CreateTable
CREATE TABLE "NewsSource" (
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
    "lastModified" TEXT
);

-- CreateTable
CREATE TABLE "NewsCategory" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "label" TEXT NOT NULL,
    "weight" INTEGER NOT NULL
);

-- CreateTable
CREATE TABLE "NewsArticle" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "sourceId" TEXT NOT NULL,
    "externalId" TEXT NOT NULL,
    "canonicalUrl" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "author" TEXT,
    "publishedAt" DATETIME,
    "fetchedAt" DATETIME NOT NULL,
    "excerpt" TEXT,
    "summary" TEXT,
    "summaryBy" TEXT,
    "mediaType" TEXT NOT NULL DEFAULT 'ARTICLE',
    "language" TEXT NOT NULL,
    "categoryId" TEXT,
    "confirmation" TEXT NOT NULL DEFAULT 'C',
    "classifiedBy" TEXT,
    "classifiedAt" DATETIME,
    "savedAt" DATETIME,
    CONSTRAINT "NewsArticle_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "NewsSource" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "NewsArticle_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "NewsCategory" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "NewsEntity" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "articleId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "teamId" TEXT,
    "extractedBy" TEXT NOT NULL,
    "confidence" REAL NOT NULL,
    CONSTRAINT "NewsEntity_articleId_fkey" FOREIGN KEY ("articleId") REFERENCES "NewsArticle" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "NewsEntity_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "Team" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "NewsMatch" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "articleId" TEXT NOT NULL,
    "matchId" TEXT NOT NULL,
    "confidence" REAL NOT NULL,
    "reason" TEXT NOT NULL,
    CONSTRAINT "NewsMatch_articleId_fkey" FOREIGN KEY ("articleId") REFERENCES "NewsArticle" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "NewsMatch_matchId_fkey" FOREIGN KEY ("matchId") REFERENCES "Match" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "NewsVerification" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "articleId" TEXT NOT NULL,
    "level" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "NewsVerification_articleId_fkey" FOREIGN KEY ("articleId") REFERENCES "NewsArticle" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "NewsConflict" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "articleAId" TEXT NOT NULL,
    "articleBId" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "NewsConflict_articleAId_fkey" FOREIGN KEY ("articleAId") REFERENCES "NewsArticle" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "NewsConflict_articleBId_fkey" FOREIGN KEY ("articleBId") REFERENCES "NewsArticle" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "NewsCollectionLog" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "sourceId" TEXT NOT NULL,
    "startedAt" DATETIME NOT NULL,
    "finishedAt" DATETIME,
    "ok" BOOLEAN NOT NULL DEFAULT false,
    "httpStatus" INTEGER,
    "fetched" INTEGER NOT NULL DEFAULT 0,
    "inserted" INTEGER NOT NULL DEFAULT 0,
    "duplicates" INTEGER NOT NULL DEFAULT 0,
    "notModified" BOOLEAN NOT NULL DEFAULT false,
    "error" TEXT,
    CONSTRAINT "NewsCollectionLog_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "NewsSource" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "NewsAgentAnalysis" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "debateId" TEXT NOT NULL,
    "articleId" TEXT NOT NULL,
    "ref" TEXT NOT NULL,
    "cited" BOOLEAN NOT NULL DEFAULT false,
    CONSTRAINT "NewsAgentAnalysis_debateId_fkey" FOREIGN KEY ("debateId") REFERENCES "Debate" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "NewsAgentAnalysis_articleId_fkey" FOREIGN KEY ("articleId") REFERENCES "NewsArticle" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "NewsDecisionImpact" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "matchId" TEXT NOT NULL,
    "articleId" TEXT NOT NULL,
    "previousDebateId" TEXT NOT NULL,
    "newDebateId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "reason" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "NewsDecisionImpact_matchId_fkey" FOREIGN KEY ("matchId") REFERENCES "Match" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "NewsDecisionImpact_articleId_fkey" FOREIGN KEY ("articleId") REFERENCES "NewsArticle" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "NewsDecisionImpact_previousDebateId_fkey" FOREIGN KEY ("previousDebateId") REFERENCES "Debate" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "NewsDecisionImpact_newDebateId_fkey" FOREIGN KEY ("newDebateId") REFERENCES "Debate" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Debate" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "matchId" TEXT,
    "title" TEXT NOT NULL,
    "mode" TEXT NOT NULL,
    "model" TEXT,
    "status" TEXT NOT NULL,
    "thinkingAgentId" TEXT,
    "heartbeatAt" DATETIME,
    "rounds" INTEGER,
    "error" TEXT,
    "finishedAt" DATETIME,
    "verdict" TEXT,
    "summary" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "parentDebateId" TEXT,
    "changeNote" TEXT,
    CONSTRAINT "Debate_matchId_fkey" FOREIGN KEY ("matchId") REFERENCES "Match" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Debate_parentDebateId_fkey" FOREIGN KEY ("parentDebateId") REFERENCES "Debate" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_Debate" ("createdAt", "error", "finishedAt", "heartbeatAt", "id", "matchId", "mode", "model", "rounds", "status", "summary", "thinkingAgentId", "title", "verdict") SELECT "createdAt", "error", "finishedAt", "heartbeatAt", "id", "matchId", "mode", "model", "rounds", "status", "summary", "thinkingAgentId", "title", "verdict" FROM "Debate";
DROP TABLE "Debate";
ALTER TABLE "new_Debate" RENAME TO "Debate";
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- CreateIndex
CREATE UNIQUE INDEX "NewsArticle_canonicalUrl_key" ON "NewsArticle"("canonicalUrl");

-- CreateIndex
CREATE INDEX "NewsArticle_publishedAt_idx" ON "NewsArticle"("publishedAt");

-- CreateIndex
CREATE INDEX "NewsArticle_categoryId_idx" ON "NewsArticle"("categoryId");

-- CreateIndex
CREATE UNIQUE INDEX "NewsArticle_sourceId_externalId_key" ON "NewsArticle"("sourceId", "externalId");

-- CreateIndex
CREATE INDEX "NewsEntity_teamId_idx" ON "NewsEntity"("teamId");

-- CreateIndex
CREATE UNIQUE INDEX "NewsMatch_articleId_matchId_key" ON "NewsMatch"("articleId", "matchId");

-- CreateIndex
CREATE UNIQUE INDEX "NewsConflict_articleAId_articleBId_key" ON "NewsConflict"("articleAId", "articleBId");

-- CreateIndex
CREATE INDEX "NewsCollectionLog_sourceId_startedAt_idx" ON "NewsCollectionLog"("sourceId", "startedAt");

-- CreateIndex
CREATE UNIQUE INDEX "NewsAgentAnalysis_debateId_ref_key" ON "NewsAgentAnalysis"("debateId", "ref");

-- CreateIndex
CREATE UNIQUE INDEX "NewsDecisionImpact_previousDebateId_articleId_key" ON "NewsDecisionImpact"("previousDebateId", "articleId");
