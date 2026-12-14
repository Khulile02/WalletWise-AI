-- CreateEnum
CREATE TYPE "ExternalFactorType" AS ENUM ('INFLATION', 'INTEREST_RATE', 'FUEL_PRICE', 'ELECTRICITY', 'EXCHANGE_RATE');

-- CreateEnum
CREATE TYPE "ExternalFactorSource" AS ENUM ('MANUAL', 'SYSTEM', 'API');

-- CreateTable
CREATE TABLE "ExternalFactor" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "type" "ExternalFactorType" NOT NULL,
    "year" INTEGER NOT NULL,
    "month" INTEGER NOT NULL,
    "changePercentage" DECIMAL(9,4) NOT NULL,
    "source" "ExternalFactorSource" NOT NULL DEFAULT 'MANUAL',
    "note" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ExternalFactor_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ExternalFactor_workspaceId_idx" ON "ExternalFactor"("workspaceId");

-- CreateIndex
CREATE INDEX "ExternalFactor_workspaceId_year_month_idx" ON "ExternalFactor"("workspaceId", "year", "month");

-- CreateIndex
CREATE INDEX "ExternalFactor_workspaceId_type_idx" ON "ExternalFactor"("workspaceId", "type");

-- CreateIndex
CREATE UNIQUE INDEX "ExternalFactor_workspaceId_type_year_month_key" ON "ExternalFactor"("workspaceId", "type", "year", "month");

-- AddForeignKey
ALTER TABLE "ExternalFactor" ADD CONSTRAINT "ExternalFactor_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
