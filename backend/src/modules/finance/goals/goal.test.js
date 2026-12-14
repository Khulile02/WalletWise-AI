import { describe, test, before, after } from "node:test";

import assert from "node:assert/strict";
import request from "supertest";

import app from "../../../app.js";
import prisma from "../../../config/database.js";

let user;
let workspace;
let goalId;

describe(
  "GOAL API TESTS",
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
          email: `goal-test-${Date.now()}@walletwise.test`,
        },
      });

      workspace = await prisma.workspace.create({
        data: {
          name: "Goal Test Workspace",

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

    test("POST should create a goal", async () => {
      const response = await request(app).post("/api/v1/goals").send({
        name: "House Deposit",

        description: "Save toward a house deposit",

        targetAmount: "100000.00",

        currentAmount: "20000.00",

        targetDate: "2028-06-30",

        priority: "HIGH",

        isActive: true,
      });

      assert.equal(response.status, 201);

      assert.equal(response.body.success, true);

      assert.equal(response.body.data.name, "House Deposit");

      assert.equal(response.body.data.targetAmount, "100000.00");

      assert.equal(response.body.data.currentAmount, "20000.00");

      assert.equal(response.body.data.isActive, true);

      goalId = response.body.data.id;

      assert.ok(goalId);
    });

    // ==================================================
    // GET ALL
    // ==================================================

    test("GET should return goals", async () => {
      const response = await request(app).get("/api/v1/goals");

      assert.equal(response.status, 200);

      assert.ok(Array.isArray(response.body.data));

      assert.ok(response.body.data.length >= 1);
    });

    // ==================================================
    // ACTIVE GOALS
    // ==================================================

    test("GET active should return active goals", async () => {
      const response = await request(app).get("/api/v1/goals/active");

      assert.equal(response.status, 200);

      assert.ok(Array.isArray(response.body.data));

      const goal = response.body.data.find((item) => item.id === goalId);

      assert.ok(goal);

      assert.equal(goal.isActive, true);
    });

    // ==================================================
    // ACTIVE SUMMARY
    // ==================================================

    test("GET active summary should calculate monthly requirement", async () => {
      const response = await request(app).get("/api/v1/goals/active/summary");

      assert.equal(response.status, 200);

      assert.equal(response.body.data.activeGoalCount, 1);

      assert.ok(Number(response.body.data.requiredMonthlyContribution) > 0);

      assert.equal(response.body.data.totalRemainingGoalAmount, "80000.00");
    });

    // ==================================================
    // DEACTIVATE
    // ==================================================

    test("PATCH active should deactivate goal", async () => {
      const response = await request(app)
        .patch(`/api/v1/goals/${goalId}/active`)
        .send({
          isActive: false,
        });

      assert.equal(response.status, 200);

      assert.equal(response.body.data.isActive, false);
    });

    // ==================================================
    // UPDATE SAVED AMOUNT
    // ==================================================

    test("PATCH should update saved amount", async () => {
      const response = await request(app)
        .patch(`/api/v1/goals/${goalId}`)
        .send({
          currentAmount: "25000.00",
        });

      assert.equal(response.status, 200);

      assert.equal(response.body.data.currentAmount, "25000.00");

      assert.equal(response.body.data.remainingAmount, "75000.00");
    });

    // ==================================================
    // INVALID CURRENT AMOUNT
    // ==================================================

    test("POST should reject current amount above target", async () => {
      const response = await request(app).post("/api/v1/goals").send({
        name: "Invalid Goal",

        targetAmount: "10000.00",

        currentAmount: "15000.00",

        targetDate: "2028-12-31",

        priority: "MEDIUM",

        isActive: true,
      });

      assert.equal(response.status, 400);
    });

    // ==================================================
    // GET ONE
    // ==================================================

    test("GET one should return goal", async () => {
      const response = await request(app).get(`/api/v1/goals/${goalId}`);

      assert.equal(response.status, 200);

      assert.equal(response.body.data.id, goalId);
    });

    // ==================================================
    // REACTIVATE BEFORE DELETE
    // ==================================================

    test("goal can be reactivated", async () => {
      const response = await request(app)
        .patch(`/api/v1/goals/${goalId}/active`)
        .send({
          isActive: true,
        });

      assert.equal(response.status, 200);

      assert.equal(response.body.data.isActive, true);
    });

    // ==================================================
    // DELETE
    // ==================================================

    test("DELETE should delete goal", async () => {
      const response = await request(app).delete(`/api/v1/goals/${goalId}`);

      assert.equal(response.status, 200);

      const goal = await prisma.goal.findUnique({
        where: {
          id: goalId,
        },
      });

      assert.equal(goal, null);
    });
  },
);
