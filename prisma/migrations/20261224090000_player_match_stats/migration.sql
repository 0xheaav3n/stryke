-- AlterTable
ALTER TABLE "Match" ADD COLUMN "detailsAt" DATETIME;
ALTER TABLE "Match" ADD COLUMN "homeFormation" TEXT;
ALTER TABLE "Match" ADD COLUMN "awayFormation" TEXT;
ALTER TABLE "Team" ADD COLUMN "colors" TEXT;

-- CreateTable
CREATE TABLE "PlayerMatchStat" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "matchId" TEXT NOT NULL,
    "teamId" TEXT NOT NULL,
    "side" TEXT NOT NULL,
    "playerRef" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "position" TEXT,
    "number" INTEGER,
    "starter" BOOLEAN NOT NULL,
    "goals" INTEGER NOT NULL,
    "assists" INTEGER NOT NULL,
    "shots" INTEGER NOT NULL,
    "shotsOnTarget" INTEGER NOT NULL,
    "foulsCommitted" INTEGER NOT NULL,
    "foulsSuffered" INTEGER NOT NULL,
    "yellow" INTEGER NOT NULL,
    "red" INTEGER NOT NULL,
    "offsides" INTEGER NOT NULL,
    CONSTRAINT "PlayerMatchStat_matchId_fkey" FOREIGN KEY ("matchId") REFERENCES "Match" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "PlayerMatchStat_matchId_playerRef_key" ON "PlayerMatchStat"("matchId", "playerRef");
CREATE INDEX "PlayerMatchStat_playerRef_idx" ON "PlayerMatchStat"("playerRef");
CREATE INDEX "PlayerMatchStat_teamId_idx" ON "PlayerMatchStat"("teamId");
