import { describe, test, before, after } from "node:test";

import assert from "node:assert/strict";
import request from "supertest";

import app from "../../../app.js";
import prisma from "../../../config/database.js";

let user;
let workspace;
let account;
let groceries;
let fuel;

describe(
  "ANALYTICS API TESTS",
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
          email: `analytics-test-${Date.now()}@walletwise.test`,
        },
      });

      // ==================================================
      // WORKSPACE
      // ==================================================

      workspace = await prisma.workspace.create({
        data: {
          name: "Analytics Test Workspace",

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

          name: "Analytics Current Account",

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

      fuel = await prisma.category.create({
        data: {
          workspaceId: workspace.id,

          name: "Fuel",

          categoryType: "EXPENSE",
        },
      });

      // ==================================================
      // INCOME
      // ==================================================

      await prisma.transaction.create({
        data: {
          accountId: account.id,

          amount: "30000.00",

          direction: "INFLOW",

          status: "POSTED",

          description: "Salary",

          bookedAt: new Date("2026-10-01T00:00:00.000Z"),
        },
      });

      // ==================================================
      // GROCERIES
      // ==================================================

      await prisma.transaction.create({
        data: {
          accountId: account.id,

          categoryId: groceries.id,

          amount: "2500.00",

          direction: "OUTFLOW",

          status: "POSTED",

          description: "Groceries",

          merchantName: "Checkers",

          bookedAt: new Date("2026-10-05T00:00:00.000Z"),
        },
      });

      // ==================================================
      // FUEL
      // ==================================================

      await prisma.transaction.create({
        data: {
          accountId: account.id,

          categoryId: fuel.id,

          amount: "1000.00",

          direction: "OUTFLOW",

          status: "POSTED",

          description: "Fuel",

          merchantName: "Shell",

          bookedAt: new Date("2026-10-10T00:00:00.000Z"),
        },
      });

      // ==================================================
      // PENDING TRANSACTION
      //
      // Should NOT count in Analytics.
      // ==================================================

      await prisma.transaction.create({
        data: {
          accountId: account.id,

          categoryId: groceries.id,

          amount: "999.00",

          direction: "OUTFLOW",

          status: "PENDING",

          description: "Pending Purchase",

          bookedAt: new Date("2026-10-12T00:00:00.000Z"),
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
    // SUMMARY
    // ==================================================

    test("GET summary should calculate income and spending", async () => {
      const response = await request(app).get(
        "/api/v1/analytics/summary?from=2026-10-01&to=2026-10-31",
      );

      assert.equal(response.status, 200);

      assert.equal(response.body.success, true);

      assert.equal(response.body.data.totalIncome, "30000.00");

      assert.equal(response.body.data.totalSpending, "3500.00");

      assert.equal(response.body.data.netCashFlow, "26500.00");

      assert.equal(response.body.data.transactionCount, 3);
    });

    // ==================================================
    // CATEGORY BREAKDOWN
    // ==================================================

    test("GET categories should return spending by category", async () => {
      const response = await request(app).get(
        "/api/v1/analytics/categories?from=2026-10-01&to=2026-10-31",
      );

      assert.equal(response.status, 200);

      assert.equal(response.body.success, true);

      assert.ok(Array.isArray(response.body.data));

      assert.ok(response.body.data.length >= 2);
    });

    // ==================================================
    // MERCHANT BREAKDOWN
    // ==================================================

    test("GET merchants should return merchant spending", async () => {
      const response = await request(app).get(
        "/api/v1/analytics/merchants?from=2026-10-01&to=2026-10-31",
      );

      assert.equal(response.status, 200);

      assert.equal(response.body.success, true);

      assert.ok(Array.isArray(response.body.data));
    });

    // ==================================================
    // MONTHLY TREND
    // ==================================================

    test("GET monthly should return monthly trend", async () => {
      const response = await request(app).get(
        "/api/v1/analytics/monthly?from=2026-10-01&to=2026-10-31",
      );

      assert.equal(response.status, 200);

      assert.equal(response.body.success, true);

      assert.ok(Array.isArray(response.body.data));

      assert.ok(response.body.data.length >= 1);
    });

    // ==================================================
    // ACCOUNT FILTER
    // ==================================================

    test("summary should support accountId filter", async () => {
      const response = await request(app).get(
        `/api/v1/analytics/summary?from=2026-10-01&to=2026-10-31&accountId=${account.id}`,
      );

      assert.equal(response.status, 200);

      assert.equal(response.body.data.totalIncome, "30000.00");

      assert.equal(response.body.data.totalSpending, "3500.00");
    });

    // ==================================================
    // INVALID DATE
    // ==================================================

    test("analytics should reject invalid date range", async () => {
      const response = await request(app).get(
        "/api/v1/analytics/summary?from=not-a-date&to=2026-10-31",
      );

      assert.equal(response.status, 400);

      assert.equal(response.body.success, false);
    });
  },
);
