/*
  Warnings:

  - You are about to drop the column `firstName` on the `User` table. All the data in the column will be lost.
  - You are about to drop the column `lastName` on the `User` table. All the data in the column will be lost.
  - You are about to drop the column `currency` on the `Workspace` table. All the data in the column will be lost.
  - You are about to drop the column `timezone` on the `Workspace` table. All the data in the column will be lost.
  - A unique constraint covering the columns `[workspaceId,userId]` on the table `WorkspaceMember` will be added. If there are existing duplicate values, this will fail.

*/
-- CreateEnum
CREATE TYPE "DebtType" AS ENUM ('CREDIT_CARD', 'PERSONAL_LOAN', 'REVOLVING_CREDIT', 'OVERDRAFT', 'VEHICLE_FINANCE', 'HOME_LOAN', 'STUDENT_LOAN', 'STORE_ACCOUNT', 'OTHER');

-- CreateEnum
CREATE TYPE "DebtPriority" AS ENUM ('LOW', 'MEDIUM', 'HIGH');

-- DropIndex
DROP INDEX "Merchant_workspaceId_normalizedName_key";

-- DropIndex
DROP INDEX "WorkspaceMember_userId_workspaceId_key";

-- AlterTable
ALTER TABLE "BalanceSnapshot" ALTER COLUMN "asOf" SET DEFAULT CURRENT_TIMESTAMP;

-- AlterTable
ALTER TABLE "Category" ALTER COLUMN "categoryType" SET DEFAULT 'EXPENSE';

-- AlterTable
ALTER TABLE "Transaction" ALTER COLUMN "description" DROP NOT NULL;

-- AlterTable
ALTER TABLE "User" DROP COLUMN "firstName",
DROP COLUMN "lastName";

-- AlterTable
ALTER TABLE "Workspace" DROP COLUMN "currency",
DROP COLUMN "timezone";

-- AlterTable
ALTER TABLE "WorkspaceMember" ADD COLUMN     "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ALTER COLUMN "role" SET DEFAULT 'MEMBER';

-- CreateTable
CREATE TABLE "Debt" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "debtType" "DebtType" NOT NULL,
    "originalBalance" DECIMAL(19,2),
    "currentBalance" DECIMAL(19,2) NOT NULL,
    "interestRate" DECIMAL(7,4),
    "minimumPayment" DECIMAL(19,2) NOT NULL,
    "plannedMonthlyPayment" DECIMAL(19,2) NOT NULL,
    "dueDay" INTEGER,
    "startDate" TIMESTAMP(3),
    "targetPayoffDate" TIMESTAMP(3),
    "priority" "DebtPriority" NOT NULL DEFAULT 'MEDIUM',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Debt_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Debt_workspaceId_idx" ON "Debt"("workspaceId");

-- CreateIndex
CREATE INDEX "Debt_workspaceId_isActive_idx" ON "Debt"("workspaceId", "isActive");

-- CreateIndex
CREATE INDEX "Debt_workspaceId_debtType_idx" ON "Debt"("workspaceId", "debtType");

-- CreateIndex
CREATE INDEX "Debt_priority_idx" ON "Debt"("priority");

-- CreateIndex
CREATE INDEX "Account_workspaceId_isActive_idx" ON "Account"("workspaceId", "isActive");

-- CreateIndex
CREATE INDEX "Account_workspaceId_accountType_idx" ON "Account"("workspaceId", "accountType");

-- CreateIndex
CREATE INDEX "BalanceSnapshot_accountId_idx" ON "BalanceSnapshot"("accountId");

-- CreateIndex
CREATE INDEX "Budget_workspaceId_year_month_idx" ON "Budget"("workspaceId", "year", "month");

-- CreateIndex
CREATE INDEX "Category_workspaceId_isActive_idx" ON "Category"("workspaceId", "isActive");

-- CreateIndex
CREATE INDEX "Merchant_workspaceId_normalizedName_idx" ON "Merchant"("workspaceId", "normalizedName");

-- CreateIndex
CREATE INDEX "Transaction_accountId_idx" ON "Transaction"("accountId");

-- CreateIndex
CREATE INDEX "Transaction_bookedAt_idx" ON "Transaction"("bookedAt");

-- CreateIndex
CREATE INDEX "Transaction_status_idx" ON "Transaction"("status");

-- CreateIndex
CREATE INDEX "WorkspaceMember_userId_idx" ON "WorkspaceMember"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "WorkspaceMember_workspaceId_userId_key" ON "WorkspaceMember"("workspaceId", "userId");

-- AddForeignKey
ALTER TABLE "Debt" ADD CONSTRAINT "Debt_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
