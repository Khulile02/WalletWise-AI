-- CreateEnum
CREATE TYPE "BillFrequency" AS ENUM ('ONCE', 'MONTHLY', 'QUARTERLY', 'YEARLY');

-- CreateEnum
CREATE TYPE "BillAmountType" AS ENUM ('FIXED', 'VARIABLE');

-- CreateTable
CREATE TABLE "Bill" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "categoryId" TEXT,
    "merchantId" TEXT,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "expectedAmount" DECIMAL(19,2) NOT NULL,
    "amountType" "BillAmountType" NOT NULL DEFAULT 'FIXED',
    "frequency" "BillFrequency" NOT NULL DEFAULT 'MONTHLY',
    "startDate" TIMESTAMP(3) NOT NULL,
    "endDate" TIMESTAMP(3),
    "autoPay" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Bill_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Bill_workspaceId_idx" ON "Bill"("workspaceId");

-- CreateIndex
CREATE INDEX "Bill_workspaceId_isActive_idx" ON "Bill"("workspaceId", "isActive");

-- CreateIndex
CREATE INDEX "Bill_workspaceId_frequency_idx" ON "Bill"("workspaceId", "frequency");

-- CreateIndex
CREATE INDEX "Bill_categoryId_idx" ON "Bill"("categoryId");

-- CreateIndex
CREATE INDEX "Bill_merchantId_idx" ON "Bill"("merchantId");

-- CreateIndex
CREATE INDEX "Bill_startDate_idx" ON "Bill"("startDate");

-- AddForeignKey
ALTER TABLE "Bill" ADD CONSTRAINT "Bill_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Bill" ADD CONSTRAINT "Bill_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "Category"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Bill" ADD CONSTRAINT "Bill_merchantId_fkey" FOREIGN KEY ("merchantId") REFERENCES "Merchant"("id") ON DELETE SET NULL ON UPDATE CASCADE;
