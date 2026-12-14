-- AlterTable
ALTER TABLE "ImportBatch" ADD COLUMN     "failedRows" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "parseErrors" JSONB,
ADD COLUMN     "validRows" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "ImportRow" ADD COLUMN     "sourceRowNumber" INTEGER;
