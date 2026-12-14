-- CreateEnum
CREATE TYPE "SuggestionSource" AS ENUM ('IMPORT', 'INSIGHT', 'FORECAST', 'PYTHON', 'USER_ACTIVITY', 'COMBINED');

-- CreateEnum
CREATE TYPE "SuggestionType" AS ENUM ('IMPORT_RESOLUTION', 'RECURRING_BILL', 'BUDGET_ADJUSTMENT', 'GOAL_ADJUSTMENT', 'DEBT_ADJUSTMENT', 'QUICK_ACTION');

-- CreateEnum
CREATE TYPE "SuggestionStatus" AS ENUM ('PENDING', 'ACCEPTED', 'APPLIED', 'DISMISSED', 'SNOOZED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "SuggestionSurface" AS ENUM ('IMPORT_REVIEW', 'INSIGHTS_FEED', 'HOME_QUICK_ACTION', 'COACH');

-- CreateEnum
CREATE TYPE "SuggestionActionType" AS ENUM ('RESOLVE_IMPORT_ROW', 'CREATE_BILL', 'UPDATE_BILL', 'SET_CATEGORY_BUDGET', 'UPDATE_GOAL_CONTRIBUTION', 'UPDATE_DEBT_PAYMENT', 'OPEN_COACH', 'OPEN_BUDGET', 'OPEN_BILLS', 'OPEN_DEBTS', 'ADD_EXPENSE', 'NONE');

-- CreateTable
CREATE TABLE "Suggestion" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "importBatchId" TEXT,
    "importRowId" TEXT,
    "source" "SuggestionSource" NOT NULL,
    "type" "SuggestionType" NOT NULL,
    "surface" "SuggestionSurface" NOT NULL,
    "status" "SuggestionStatus" NOT NULL DEFAULT 'PENDING',
    "priority" INTEGER NOT NULL DEFAULT 0,
    "score" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "confidence" DOUBLE PRECISION,
    "title" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "actionType" "SuggestionActionType" NOT NULL DEFAULT 'NONE',
    "actionLabel" TEXT,
    "actionPayload" JSONB,
    "evidence" JSONB,
    "dedupeKey" TEXT NOT NULL,
    "appliedEntityType" TEXT,
    "appliedEntityId" TEXT,
    "snoozedUntil" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3),
    "resolvedAt" TIMESTAMP(3),
    "appliedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Suggestion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Suggestion_workspaceId_idx" ON "Suggestion"("workspaceId");

-- CreateIndex
CREATE INDEX "Suggestion_workspaceId_status_idx" ON "Suggestion"("workspaceId", "status");

-- CreateIndex
CREATE INDEX "Suggestion_workspaceId_source_status_idx" ON "Suggestion"("workspaceId", "source", "status");

-- CreateIndex
CREATE INDEX "Suggestion_workspaceId_surface_status_idx" ON "Suggestion"("workspaceId", "surface", "status");

-- CreateIndex
CREATE INDEX "Suggestion_importBatchId_idx" ON "Suggestion"("importBatchId");

-- CreateIndex
CREATE INDEX "Suggestion_importRowId_idx" ON "Suggestion"("importRowId");

-- CreateIndex
CREATE INDEX "Suggestion_priority_score_idx" ON "Suggestion"("priority", "score");

-- CreateIndex
CREATE UNIQUE INDEX "Suggestion_workspaceId_dedupeKey_key" ON "Suggestion"("workspaceId", "dedupeKey");

-- AddForeignKey
ALTER TABLE "Suggestion" ADD CONSTRAINT "Suggestion_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Suggestion" ADD CONSTRAINT "Suggestion_importBatchId_fkey" FOREIGN KEY ("importBatchId") REFERENCES "ImportBatch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Suggestion" ADD CONSTRAINT "Suggestion_importRowId_fkey" FOREIGN KEY ("importRowId") REFERENCES "ImportRow"("id") ON DELETE SET NULL ON UPDATE CASCADE;
