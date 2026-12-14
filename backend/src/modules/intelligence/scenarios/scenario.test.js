import { describe, test, before, after } from "node:test";

import assert from "node:assert/strict";
import request from "supertest";

import app from "../../../app.js";
import prisma from "../../../config/database.js";

let user;
let workspace;
let groceries;
let debt;

describe(
  "SCENARIO API TESTS",
  {
    concurrency: false,
  },
  () => {
    before(async () => {
      await prisma.$connect();

      user = await prisma.user.create({
        data: {
          email: `scenario-${Date.now()}@walletwise.test`,
        },
      });

      workspace = await prisma.workspace.create({
        data: {
          name: "Scenario Test Workspace",

          memberships: {
            create: {
              userId: user.id,

              role: "OWNER",
            },
          },
        },
      });

      process.env.DEV_WORKSPACE_ID = workspace.id;

      groceries = await prisma.category.create({
        data: {
          workspaceId: workspace.id,

          name: "Groceries",

          categoryType: "EXPENSE",
        },
      });

      await prisma.budget.create({
        data: {
          workspaceId: workspace.id,

          year: 2026,

          month: 10,

          expectedIncome: "30000.00",

          allocations: {
            create: {
              categoryId: groceries.id,

              plannedAmount: "4000.00",
            },
          },
        },
      });

      debt = await prisma.debt.create({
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
    });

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

    test("runs temporary debt-payment scenario", async () => {
      const response = await request(app)
        .post("/api/v1/scenarios/monthly")
        .send({
          year: 2026,

          month: 10,

          name: "Increase loan payment",

          changes: {
            debts: [
              {
                debtId: debt.id,

                plannedMonthlyPayment: "3000.00",
              },
            ],
          },
        });

      assert.equal(response.status, 200);

      assert.equal(response.body.success, true);

      assert.equal(response.body.data.persisted, false);

      assert.equal(response.body.data.baseline.debtRepayments, "1500.00");

      assert.equal(response.body.data.scenario.debtRepayments, "3000.00");

      assert.equal(response.body.data.difference.debts, "1500.00");
    });

    test("income increase improves monthly buffer", async () => {
      const response = await request(app)
        .post("/api/v1/scenarios/monthly")
        .send({
          year: 2026,

          month: 10,

          changes: {
            expectedIncome: "35000.00",
          },
        });

      assert.equal(response.status, 200);

      assert.equal(response.body.data.difference.expectedIncome, "5000.00");

      assert.equal(response.body.data.impact, "IMPROVED");
    });

    test("scenario does not modify real debt", async () => {
      const storedDebt = await prisma.debt.findUnique({
        where: {
          id: debt.id,
        },
      });

      assert.equal(storedDebt.plannedMonthlyPayment.toString(), "1500");
    });

    test("rejects scenario with no changes", async () => {
      const response = await request(app)
        .post("/api/v1/scenarios/monthly")
        .send({
          year: 2026,

          month: 10,

          changes: {},
        });

      assert.equal(response.status, 400);
    });
  },
);
