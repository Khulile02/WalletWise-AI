import { describe, test, before, after } from "node:test";

import assert from "node:assert/strict";
import request from "supertest";

import app from "../../../app.js";
import prisma from "../../../config/database.js";

let user;
let workspace;
let account;
let groceries;
let salary;
let goal;

describe(
  "PLANNING API TESTS",
  {
    concurrency: false,
  },
  () => {
    // ==================================================
    // SETUP
    // ==================================================

    before(async () => {
      await prisma.$connect();

      // ==================================================
      // USER
      // ==================================================

      user = await prisma.user.create({
        data: {
          email: `planning-test-${Date.now()}@walletwise.test`,
        },
      });

      // ==================================================
      // WORKSPACE
      // ==================================================

      workspace = await prisma.workspace.create({
        data: {
          name: "Planning Test Workspace",

          memberships: {
            create: {
              userId: user.id,

              role: "OWNER",
            },
          },
        },
      });

      process.env.DEV_WORKSPACE_ID = workspace.id;

      // ==================================================
      // ACCOUNT
      // ==================================================

      account = await prisma.account.create({
        data: {
          workspaceId: workspace.id,

          name: "Planning Current Account",

          institution: "Test Bank",

          accountType: "CURRENT",

          currency: "ZAR",
        },
      });

      // ==================================================
      // CATEGORIES
      // ==================================================

      groceries = await prisma.category.create({
        data: {
          workspaceId: workspace.id,

          name: "Groceries",

          categoryType: "EXPENSE",
        },
      });

      salary = await prisma.category.create({
        data: {
          workspaceId: workspace.id,

          name: "Salary",

          categoryType: "INCOME",
        },
      });

      // ==================================================
      // BUDGET
      //
      // Effective from October 2026 onward.
      // ==================================================

      await prisma.budget.create({
        data: {
          workspaceId: workspace.id,

          year: 2026,

          month: 10,

          expectedIncome: "30000.00",

          allocations: {
            create: [
              {
                categoryId: groceries.id,

                plannedAmount: "4000.00",
              },
            ],
          },
        },
      });

      // ==================================================
      // ACTIVE GOAL
      // ==================================================

      goal = await prisma.goal.create({
        data: {
          workspaceId: workspace.id,

          name: "Emergency Fund",

          description: "Build emergency savings",

          targetAmount: "12000.00",

          currentAmount: "0.00",

          targetDate: new Date("2027-10-31T00:00:00.000Z"),

          priority: "HIGH",

          isActive: true,
        },
      });

      // ==================================================
      // ACTIVE DEBT
      // ==================================================

      await prisma.debt.create({
        data: {
          workspaceId: workspace.id,

          name: "Test Loan",

          debtType: "PERSONAL_LOAN",

          originalBalance: "20000.00",

          currentBalance: "15000.00",

          interestRate: "12.0000",

          minimumPayment: "1000.00",

          plannedMonthlyPayment: "1500.00",

          priority: "HIGH",

          isActive: true,
        },
      });

      // ==================================================
      // MONTHLY BILL
      // ==================================================

      await prisma.bill.create({
        data: {
          workspaceId: workspace.id,

          name: "Internet",

          expectedAmount: "500.00",

          amountType: "FIXED",

          frequency: "MONTHLY",

          startDate: new Date("2026-10-05T00:00:00.000Z"),

          autoPay: true,

          isActive: true,
        },
      });

      // ==================================================
      // ACTUAL INCOME
      // ==================================================

      await prisma.transaction.create({
        data: {
          accountId: account.id,

          categoryId: salary.id,

          amount: "30000.00",

          direction: "INFLOW",

          status: "POSTED",

          description: "Salary",

          bookedAt: new Date("2026-10-01T00:00:00.000Z"),
        },
      });

      // ==================================================
      // ACTUAL SPENDING
      // ==================================================

      await prisma.transaction.create({
        data: {
          accountId: account.id,

          categoryId: groceries.id,

          amount: "2000.00",

          direction: "OUTFLOW",

          status: "POSTED",

          description: "Groceries",

          bookedAt: new Date("2026-10-10T00:00:00.000Z"),
        },
      });
    });

    // ==================================================
    // CLEANUP
    // ==================================================

    after(async () => {
      if (workspace) {
        await prisma.workspace.delete({
          where: {
            id: workspace.id,
          },
        });
      }

      if (user) {
        await prisma.user.delete({
          where: {
            id: user.id,
          },
        });
      }

      delete process.env.DEV_WORKSPACE_ID;

      await prisma.$disconnect();
    });

    // ==================================================
    // COMBINE FINANCIAL DOMAINS
    // ==================================================

    test("GET monthly plan should combine budget, bills, goals and debts", async () => {
      const response = await request(app).get(
        "/api/v1/planning/monthly?year=2026&month=10",
      );

      assert.equal(response.status, 200);

      assert.equal(response.body.success, true);

      const plan = response.body.data;

      assert.equal(plan.planned.expectedIncome, "30000.00");

      assert.equal(plan.planned.categoryBudgetTotal, "4000.00");

      assert.equal(plan.planned.billCommitments, "500.00");

      assert.equal(plan.planned.debtRepayments, "1500.00");

      assert.ok(Number(plan.planned.activeGoalContribution) > 0);

      assert.ok(Number(plan.planned.totalPlanned) > 6000);

      assert.ok(plan.budget);

      assert.ok(plan.bills);

      assert.ok(plan.goals);

      assert.ok(plan.debts);
    });

    // ==================================================
    // ACTUAL TRANSACTIONS
    // ==================================================

    test("monthly plan should include actual income and spending", async () => {
      const response = await request(app).get(
        "/api/v1/planning/monthly?year=2026&month=10",
      );

      assert.equal(response.status, 200);

      const actual = response.body.data.actual;

      assert.equal(actual.actualIncome, "30000.00");

      assert.equal(actual.actualSpending, "2000.00");

      assert.equal(actual.cashRemainingBeforeCommitments, "28000.00");
    });

    // ==================================================
    // GOAL CONTRIBUTION
    // ==================================================

    test("active goal should contribute to monthly plan", async () => {
      const response = await request(app).get(
        "/api/v1/planning/monthly?year=2026&month=10",
      );

      assert.equal(response.status, 200);

      assert.ok(Number(response.body.data.planned.activeGoalContribution) > 0);
    });

    // ==================================================
    // DEACTIVATE GOAL
    // ==================================================

    test("deactivating goal should remove its monthly contribution", async () => {
      await request(app).patch(`/api/v1/goals/${goal.id}/active`).send({
        isActive: false,
      });

      const response = await request(app).get(
        "/api/v1/planning/monthly?year=2026&month=10",
      );

      assert.equal(response.status, 200);

      assert.equal(response.body.data.planned.activeGoalContribution, "0.00");

      // Reactivate for later tests.
      await request(app).patch(`/api/v1/goals/${goal.id}/active`).send({
        isActive: true,
      });
    });

    // ==================================================
    // INVALID MONTH
    // ==================================================

    test("invalid month should return validation error", async () => {
      const response = await request(app).get(
        "/api/v1/planning/monthly?year=2026&month=13",
      );

      assert.equal(response.status, 400);
    });

    // ==================================================
    // PERIOD BEFORE FIRST BUDGET
    //
    // October is the first budget version, so September
    // should not inherit anything.
    // ==================================================

    test("month before first budget should return 404", async () => {
      const response = await request(app).get(
        "/api/v1/planning/monthly?year=2026&month=9",
      );

      assert.equal(response.status, 404);
    });

    // ==================================================
    // BUDGET INHERITANCE
    // ==================================================

    test("future month should inherit latest recurring budget", async () => {
      const response = await request(app).get(
        "/api/v1/planning/monthly?year=2026&month=11",
      );

      assert.equal(response.status, 200);

      assert.equal(response.body.data.budget.effectiveFrom.year, 2026);

      assert.equal(response.body.data.budget.effectiveFrom.month, 10);

      assert.equal(response.body.data.budget.inherited, true);
    });
  },
);
