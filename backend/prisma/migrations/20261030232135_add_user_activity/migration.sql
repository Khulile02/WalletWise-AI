-- CreateEnum
CREATE TYPE "UserActivityType" AS ENUM ('SUGGESTION_VIEWED', 'SUGGESTION_APPLIED', 'SUGGESTION_DISMISSED', 'SUGGESTION_SNOOZED', 'QUICK_ACTION_USED', 'DOMAIN_VIEWED', 'COACH_USED');

-- CreateTable
CREATE TABLE "UserActivity" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "suggestionId" TEXT,
    "type" "UserActivityType" NOT NULL,
    "actionType" "SuggestionActionType",
    "surface" "SuggestionSurface",
    "entityType" TEXT,
    "entityId" TEXT,
    "metadata" JSONB,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UserActivity_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "UserActivity_workspaceId_userId_occurredAt_idx" ON "UserActivity"("workspaceId", "userId", "occurredAt");

-- CreateIndex
CREATE INDEX "UserActivity_workspaceId_userId_type_occurredAt_idx" ON "UserActivity"("workspaceId", "userId", "type", "occurredAt");

-- CreateIndex
CREATE INDEX "UserActivity_workspaceId_userId_actionType_occurredAt_idx" ON "UserActivity"("workspaceId", "userId", "actionType", "occurredAt");

-- CreateIndex
CREATE INDEX "UserActivity_suggestionId_occurredAt_idx" ON "UserActivity"("suggestionId", "occurredAt");

-- CreateIndex
CREATE INDEX "UserActivity_workspaceId_entityType_entityId_occurredAt_idx" ON "UserActivity"("workspaceId", "entityType", "entityId", "occurredAt");

-- AddForeignKey
ALTER TABLE "UserActivity" ADD CONSTRAINT "UserActivity_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserActivity" ADD CONSTRAINT "UserActivity_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserActivity" ADD CONSTRAINT "UserActivity_suggestionId_fkey" FOREIGN KEY ("suggestionId") REFERENCES "Suggestion"("id") ON DELETE SET NULL ON UPDATE CASCADE;
