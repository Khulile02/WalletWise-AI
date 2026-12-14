import { describe, test, before, after } from "node:test";

import assert from "node:assert/strict";
import request from "supertest";

import app from "../../../app.js";
import prisma from "../../../config/database.js";

let user;
let workspace;
let debtId;

describe(
  "DEBT API TESTS",
  {
    concurrency: false,
  },
  () => {
    // ==================================================
    // SETUP
    // ==================================================

    before(async () => {
      await prisma.$connect();

      user = await prisma.user.create({
        data: {
          email: `debt-test-${Date.now()}@walletwise.test`,
        },
      });

      workspace = await prisma.workspace.create({
        data: {
          name: "Debt Test Workspace",

          memberships: {
            create: {
              userId: user.id,

              role: "OWNER",
            },
          },
        },
      });

      process.env.DEV_WORKSPACE_ID = workspace.id;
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
    // CREATE
    // ==================================================

    test("creates a debt", async () => {
      const response = await request(app).post("/api/v1/debts").send({
        name: "Personal Loan",

        description: "Test personal loan",

        debtType: "PERSONAL_LOAN",

        originalBalance: "115000.00",

        currentBalance: "80000.00",

        interestRate: "28.0000",

        minimumPayment: "3000.00",

        plannedMonthlyPayment: "5000.00",

        dueDay: 25,

        priority: "HIGH",

        isActive: true,
      });

      assert.equal(response.status, 201);

      assert.equal(response.body.data.name, "Personal Loan");

      assert.equal(response.body.data.currentBalance, "80000");

      assert.equal(response.body.data.plannedMonthlyPayment, "5000");

      debtId = response.body.data.id;

      assert.ok(debtId);
    });

    // ==================================================
    // REJECT PAYMENT BELOW MINIMUM
    // ==================================================

    test("rejects planned payment below minimum payment", async () => {
      const response = await request(app).post("/api/v1/debts").send({
        name: "Invalid Credit Card",

        debtType: "CREDIT_CARD",

        currentBalance: "20000.00",

        minimumPayment: "2000.00",

        plannedMonthlyPayment: "1000.00",
      });

      assert.equal(response.status, 400);
    });

    // ==================================================
    // GET ALL
    // ==================================================

    test("returns all debts", async () => {
      const response = await request(app).get("/api/v1/debts");

      assert.equal(response.status, 200);

      assert.equal(response.body.data.length, 1);
    });

    // ==================================================
    // GET ONE
    // ==================================================

    test("returns one debt", async () => {
      const response = await request(app).get(`/api/v1/debts/${debtId}`);

      assert.equal(response.status, 200);

      assert.equal(response.body.data.id, debtId);
    });

    // ==================================================
    // SUMMARY
    // ==================================================

    test("returns active debt summary", async () => {
      const response = await request(app).get("/api/v1/debts/summary");

      assert.equal(response.status, 200);

      assert.equal(response.body.data.activeDebtCount, 1);

      assert.equal(response.body.data.totalCurrentBalance, "80000.00");

      assert.equal(response.body.data.totalMinimumPayment, "3000.00");

      assert.equal(response.body.data.totalPlannedMonthlyPayment, "5000.00");
    });

    // ==================================================
    // UPDATE
    // ==================================================

    test("updates debt balance and planned payment", async () => {
      const response = await request(app)
        .patch(`/api/v1/debts/${debtId}`)
        .send({
          currentBalance: "75000.00",

          plannedMonthlyPayment: "5500.00",
        });

      assert.equal(response.status, 200);

      assert.equal(response.body.data.currentBalance, "75000");

      assert.equal(response.body.data.plannedMonthlyPayment, "5500");
    });

    // ==================================================
    // DEACTIVATE
    // ==================================================

    test("deactivates debt", async () => {
      const response = await request(app)
        .patch(`/api/v1/debts/${debtId}/active`)
        .send({
          isActive: false,
        });

      assert.equal(response.status, 200);

      assert.equal(response.body.data.isActive, false);
    });

    // ==================================================
    // SUMMARY EXCLUDES INACTIVE
    // ==================================================

    test("summary excludes inactive debt", async () => {
      const response = await request(app).get("/api/v1/debts/summary");

      assert.equal(response.status, 200);

      assert.equal(response.body.data.activeDebtCount, 0);

      assert.equal(response.body.data.totalPlannedMonthlyPayment, "0.00");
    });

    // ==================================================
    // REACTIVATE
    // ==================================================

    test("reactivates debt", async () => {
      const response = await request(app)
        .patch(`/api/v1/debts/${debtId}/active`)
        .send({
          isActive: true,
        });

      assert.equal(response.status, 200);

      assert.equal(response.body.data.isActive, true);
    });

    // ==================================================
    // ARCHIVE
    // ==================================================

    test("archives debt", async () => {
      const response = await request(app).delete(`/api/v1/debts/${debtId}`);

      assert.equal(response.status, 200);

      const debt = await prisma.debt.findUnique({
        where: {
          id: debtId,
        },
      });

      assert.equal(debt.isActive, false);
    });
  },
);
