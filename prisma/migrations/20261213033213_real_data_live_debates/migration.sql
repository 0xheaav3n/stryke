-- AlterTable
ALTER TABLE "Debate" ADD COLUMN "error" TEXT;
ALTER TABLE "Debate" ADD COLUMN "finishedAt" DATETIME;
ALTER TABLE "Debate" ADD COLUMN "rounds" INTEGER;
ALTER TABLE "Debate" ADD COLUMN "thinkingAgentId" TEXT;

-- AlterTable
ALTER TABLE "Match" ADD COLUMN "oddsFetchedAt" DATETIME;

-- AlterTable
ALTER TABLE "OddsQuote" ADD COLUMN "avgPrice" REAL;
ALTER TABLE "OddsQuote" ADD COLUMN "books" INTEGER;

-- AlterTable
ALTER TABLE "SuggestionLeg" ADD COLUMN "bookmaker" TEXT;
ALTER TABLE "SuggestionLeg" ADD COLUMN "estimatedProbability" REAL;

-- CreateTable
CREATE TABLE "Standing" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "competitionId" TEXT NOT NULL,
    "teamId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "played" INTEGER NOT NULL,
    "won" INTEGER NOT NULL,
    "draw" INTEGER NOT NULL,
    "lost" INTEGER NOT NULL,
    "goalsFor" INTEGER NOT NULL,
    "goalsAgainst" INTEGER NOT NULL,
    "points" INTEGER NOT NULL,
    "form" TEXT,
    "source" TEXT NOT NULL,
    "fetchedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "DebateMatch" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "debateId" TEXT NOT NULL,
    "matchId" TEXT NOT NULL,
    "ref" TEXT NOT NULL,
    CONSTRAINT "DebateMatch_debateId_fkey" FOREIGN KEY ("debateId") REFERENCES "Debate" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "DebateMatch_matchId_fkey" FOREIGN KEY ("matchId") REFERENCES "Match" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "Standing_competitionId_teamId_key" ON "Standing"("competitionId", "teamId");

-- CreateIndex
CREATE UNIQUE INDEX "DebateMatch_debateId_ref_key" ON "DebateMatch"("debateId", "ref");
