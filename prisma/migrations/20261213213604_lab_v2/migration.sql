-- AlterTable
ALTER TABLE "Suggestion" ADD COLUMN "expectedValue" REAL;
ALTER TABLE "Suggestion" ADD COLUMN "result" TEXT;
ALTER TABLE "Suggestion" ADD COLUMN "settledAt" DATETIME;
ALTER TABLE "Suggestion" ADD COLUMN "stake" REAL;
ALTER TABLE "Suggestion" ADD COLUMN "support" TEXT;

-- AlterTable
ALTER TABLE "SuggestionLeg" ADD COLUMN "closingOdds" REAL;
ALTER TABLE "SuggestionLeg" ADD COLUMN "marketProb" REAL;
ALTER TABLE "SuggestionLeg" ADD COLUMN "modelProb" REAL;
ALTER TABLE "SuggestionLeg" ADD COLUMN "result" TEXT;
ALTER TABLE "SuggestionLeg" ADD COLUMN "winamax" REAL;
