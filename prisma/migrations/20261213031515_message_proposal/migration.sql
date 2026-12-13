-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_DebateMessage" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "debateId" TEXT NOT NULL,
    "agentId" TEXT NOT NULL,
    "replyToId" TEXT,
    "round" INTEGER NOT NULL,
    "stance" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "suggestionId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "DebateMessage_debateId_fkey" FOREIGN KEY ("debateId") REFERENCES "Debate" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "DebateMessage_agentId_fkey" FOREIGN KEY ("agentId") REFERENCES "Agent" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "DebateMessage_replyToId_fkey" FOREIGN KEY ("replyToId") REFERENCES "DebateMessage" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "DebateMessage_suggestionId_fkey" FOREIGN KEY ("suggestionId") REFERENCES "Suggestion" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_DebateMessage" ("agentId", "content", "createdAt", "debateId", "id", "replyToId", "round", "stance") SELECT "agentId", "content", "createdAt", "debateId", "id", "replyToId", "round", "stance" FROM "DebateMessage";
DROP TABLE "DebateMessage";
ALTER TABLE "new_DebateMessage" RENAME TO "DebateMessage";
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
