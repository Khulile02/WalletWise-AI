-- CreateEnum
CREATE TYPE "ImportBatchStatus" AS ENUM ('UPLOADED', 'REVIEW_REQUIRED', 'READY_TO_COMMIT', 'COMMITTED', 'FAILED');

-- CreateEnum
CREATE TYPE "ImportRowDecision" AS ENUM ('PENDING', 'IMPORT', 'CONFIRM_TRANSFER', 'IGNORE');

-- CreateTable
CREATE TABLE "ImportBatch" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "sourceBank" TEXT,
    "originalFilename" TEXT NOT NULL,
    "mimeType" TEXT,
    "fileSize" INTEGER,
    "fileHash" TEXT NOT NULL,
    "status" "ImportBatchStatus" NOT NULL DEFAULT 'UPLOADED',
    "totalRows" INTEGER NOT NULL DEFAULT 0,
    "analysisVersion" TEXT,
    "committedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ImportBatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ImportRow" (
    "id" TEXT NOT NULL,
    "importBatchId" TEXT NOT NULL,
    "rowNumber" INTEGER NOT NULL,
    "bookedAt" TIMESTAMP(3) NOT NULL,
    "description" TEXT NOT NULL,
    "normalizedDescription" TEXT,
    "reference" TEXT,
    "amount" DECIMAL(18,2) NOT NULL,
    "direction" "TransactionDirection" NOT NULL,
    "balance" DECIMAL(18,2),
    "financialTreatment" TEXT,
    "reviewRequired" BOOLEAN NOT NULL DEFAULT false,
    "reviewData" JSONB,
    "decision" "ImportRowDecision" NOT NULL DEFAULT 'PENDING',
    "decisionCategoryId" TEXT,
    "decisionMerchantName" TEXT,
    "decisionNote" TEXT,
    "committedTransactionId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ImportRow_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ImportBatch_workspaceId_createdAt_idx" ON "ImportBatch"("workspaceId", "createdAt");

-- CreateIndex
CREATE INDEX "ImportBatch_accountId_createdAt_idx" ON "ImportBatch"("accountId", "createdAt");

-- CreateIndex
CREATE INDEX "ImportBatch_status_idx" ON "ImportBatch"("status");

-- CreateIndex
CREATE UNIQUE INDEX "ImportBatch_workspaceId_accountId_fileHash_key" ON "ImportBatch"("workspaceId", "accountId", "fileHash");

-- CreateIndex
CREATE UNIQUE INDEX "ImportRow_committedTransactionId_key" ON "ImportRow"("committedTransactionId");

-- CreateIndex
CREATE INDEX "ImportRow_importBatchId_decision_idx" ON "ImportRow"("importBatchId", "decision");

-- CreateIndex
CREATE INDEX "ImportRow_importBatchId_reviewRequired_idx" ON "ImportRow"("importBatchId", "reviewRequired");

-- CreateIndex
CREATE UNIQUE INDEX "ImportRow_importBatchId_rowNumber_key" ON "ImportRow"("importBatchId", "rowNumber");

-- AddForeignKey
ALTER TABLE "ImportBatch" ADD CONSTRAINT "ImportBatch_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ImportBatch" ADD CONSTRAINT "ImportBatch_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ImportRow" ADD CONSTRAINT "ImportRow_importBatchId_fkey" FOREIGN KEY ("importBatchId") REFERENCES "ImportBatch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ImportRow" ADD CONSTRAINT "ImportRow_committedTransactionId_fkey" FOREIGN KEY ("committedTransactionId") REFERENCES "Transaction"("id") ON DELETE SET NULL ON UPDATE CASCADE;
