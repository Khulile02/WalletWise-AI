-- DropIndex
DROP INDEX "ImportRow_committedTransactionId_key";

-- CreateIndex
CREATE INDEX "ImportRow_committedTransactionId_idx" ON "ImportRow"("committedTransactionId");
