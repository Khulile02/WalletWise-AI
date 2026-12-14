import { describe, test, before, after } from "node:test";

import assert from "node:assert/strict";
import request from "supertest";

import app from "../../../app.js";
import prisma from "../../../config/database.js";

let testUser;
let testWorkspace;
let testAccount;

let groceries;
let fuel;
let salary;

let octoberBudgetId;
let januaryBudgetId;

describe(
  "RECURRING BUDGET API TESTS",
  {
    concurrency: false,
  },
  () => {
    before(async () => {
      await prisma.$connect();

      testUser = await prisma.user.create({
        data: {
          email: `recurring-budget-${Date.now()}@walletwise.test`,
        },
      });

      testWorkspace = await prisma.workspace.create({
        data: {
          name: "Recurring Budget Test",

          memberships: {
            create: {
              userId: testUser.id,

              role: "OWNER",
            },
          },
        },
      });

      testAccount = await prisma.account.create({
        data: {
          workspaceId: testWorkspace.id,

          name: "FNB Test",

          institution: "FNB",

          accountType: "CURRENT",

          currency: "ZAR",
        },
      });

      groceries = await prisma.category.create({
        data: {
          workspaceId: testWorkspace.id,

          name: "Groceries",

          categoryType: "EXPENSE",
        },
      });

      fuel = await prisma.category.create({
        data: {
          workspaceId: testWorkspace.id,

          name: "Fuel",

          categoryType: "EXPENSE",
        },
      });

      salary = await prisma.category.create({
        data: {
          workspaceId: testWorkspace.id,

          name: "Salary",

          categoryType: "INCOME",
        },
      });

      // NOVEMBER ACTUAL DATA
      await prisma.transaction.create({
        data: {
          accountId: testAccount.id,

          categoryId: salary.id,

          amount: "30000.00",

          description: "November Salary",

          direction: "INFLOW",

          status: "POSTED",

          bookedAt: new Date("2026-11-01T00:00:00.000Z"),
        },
      });

      await prisma.transaction.create({
        data: {
          accountId: testAccount.id,

          categoryId: groceries.id,

          amount: "1000.00",

          description: "November Groceries",

          direction: "OUTFLOW",

          status: "POSTED",

          bookedAt: new Date("2026-11-05T00:00:00.000Z"),
        },
      });

      process.env.DEV_WORKSPACE_ID = testWorkspace.id;
    });

    after(async () => {
      if (testWorkspace) {
        await prisma.workspace.delete({
          where: {
            id: testWorkspace.id,
          },
        });
      }

      if (testUser) {
        await prisma.user.delete({
          where: {
            id: testUser.id,
          },
        });
      }

      delete process.env.DEV_WORKSPACE_ID;

      await prisma.$disconnect();
    });

    test("creates budget version effective October 2026", async () => {
      const response = await request(app)
        .post("/api/v1/budgets")
        .send({
          year: 2026,
          month: 10,

          expectedIncome: "30000.00",

          allocations: [
            {
              categoryId: groceries.id,

              plannedAmount: "4000.00",
            },

            {
              categoryId: fuel.id,

              plannedAmount: "2000.00",
            },
          ],
        });

      assert.equal(response.status, 201);

      octoberBudgetId = response.body.data.id;

      assert.deepEqual(response.body.data.effectiveFrom, {
        year: 2026,
        month: 10,
      });

      assert.equal(response.body.data.inherited, false);
    });

    test("November automatically inherits October budget", async () => {
      const response = await request(app).get(
        "/api/v1/budgets/current?year=2026&month=11",
      );

      assert.equal(response.status, 200);

      assert.equal(response.body.data.id, octoberBudgetId);

      assert.equal(response.body.data.inherited, true);

      assert.deepEqual(response.body.data.effectiveFrom, {
        year: 2026,
        month: 10,
      });

      assert.deepEqual(response.body.data.period, {
        year: 2026,
        month: 11,
      });

      assert.equal(response.body.data.actualIncome, "30000.00");

      assert.equal(response.body.data.budgetedSpending, "1000.00");
    });

    test("December also inherits October budget", async () => {
      const response = await request(app).get(
        "/api/v1/budgets/current?year=2026&month=12",
      );

      assert.equal(response.status, 200);

      assert.equal(response.body.data.id, octoberBudgetId);

      assert.equal(response.body.data.inherited, true);
    });

    test("creates a new version effective January 2027", async () => {
      const response = await request(app)
        .post("/api/v1/budgets")
        .send({
          year: 2027,
          month: 1,

          expectedIncome: "32000.00",

          allocations: [
            {
              categoryId: groceries.id,

              plannedAmount: "5000.00",
            },

            {
              categoryId: fuel.id,

              plannedAmount: "2500.00",
            },
          ],
        });

      assert.equal(response.status, 201);

      januaryBudgetId = response.body.data.id;

      assert.notEqual(januaryBudgetId, octoberBudgetId);
    });

    test("February 2027 inherits January version", async () => {
      const response = await request(app).get(
        "/api/v1/budgets/current?year=2027&month=2",
      );

      assert.equal(response.status, 200);

      assert.equal(response.body.data.id, januaryBudgetId);

      assert.equal(response.body.data.plannedCategoryTotal, "7500.00");

      assert.deepEqual(response.body.data.effectiveFrom, {
        year: 2027,
        month: 1,
      });
    });

    test("historical December still uses October version", async () => {
      const response = await request(app).get(
        "/api/v1/budgets/current?year=2026&month=12",
      );

      assert.equal(response.status, 200);

      assert.equal(response.body.data.id, octoberBudgetId);

      assert.equal(response.body.data.plannedCategoryTotal, "6000.00");
    });

    test("rejects second version starting in same month", async () => {
      const response = await request(app)
        .post("/api/v1/budgets")
        .send({
          year: 2027,
          month: 1,

          expectedIncome: "40000.00",

          allocations: [
            {
              categoryId: groceries.id,

              plannedAmount: "6000.00",
            },
          ],
        });

      assert.equal(response.status, 409);
    });

    test("rejects income category allocation", async () => {
      const response = await request(app)
        .post("/api/v1/budgets")
        .send({
          year: 2027,
          month: 4,

          expectedIncome: "30000.00",

          allocations: [
            {
              categoryId: salary.id,

              plannedAmount: "5000.00",
            },
          ],
        });

      assert.equal(response.status, 400);
    });

    test("returns all budget versions", async () => {
      const response = await request(app).get("/api/v1/budgets");

      assert.equal(response.status, 200);

      assert.equal(response.body.data.length, 2);
    });
  },
);
