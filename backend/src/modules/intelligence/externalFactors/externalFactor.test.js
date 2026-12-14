import { describe, test, before, after } from "node:test";

import assert from "node:assert/strict";
import request from "supertest";

import app from "../../../app.js";
import prisma from "../../../config/database.js";

let user;
let workspace;
let factorId;

describe(
  "EXTERNAL FACTOR API TESTS",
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
          email: `external-factor-${Date.now()}@walletwise.test`,
        },
      });

      workspace = await prisma.workspace.create({
        data: {
          name: "External Factor Test",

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

    test("creates fuel price factor", async () => {
      const response = await request(app)
        .post("/api/v1/external-factors")
        .send({
          type: "FUEL_PRICE",

          year: 2026,

          month: 10,

          changePercentage: "6.00",

          source: "MANUAL",

          note: "Test fuel-price increase",

          isActive: true,
        });

      assert.equal(response.status, 201);

      assert.equal(response.body.data.type, "FUEL_PRICE");

      assert.equal(response.body.data.changePercentage, 6);

      factorId = response.body.data.id;
    });

    // ==================================================
    // CREATE INFLATION
    // ==================================================

    test("creates inflation factor", async () => {
      const response = await request(app)
        .post("/api/v1/external-factors")
        .send({
          type: "INFLATION",

          year: 2026,

          month: 10,

          changePercentage: "4.50",

          source: "MANUAL",
        });

      assert.equal(response.status, 201);
    });

    // ==================================================
    // MONTHLY
    // ==================================================

    test("returns monthly adjustments", async () => {
      const response = await request(app).get(
        "/api/v1/external-factors/monthly?year=2026&month=10",
      );

      assert.equal(response.status, 200);

      assert.equal(response.body.data.factorCount, 2);

      assert.equal(response.body.data.adjustments.fuelPercentage, 6);

      assert.equal(
        response.body.data.adjustments.generalSpendingPercentage,
        4.5,
      );
    });

    // ==================================================
    // DUPLICATE
    // ==================================================

    test("rejects duplicate type for same month", async () => {
      const response = await request(app)
        .post("/api/v1/external-factors")
        .send({
          type: "FUEL_PRICE",

          year: 2026,

          month: 10,

          changePercentage: "10.00",
        });

      assert.equal(response.status, 409);
    });

    // ==================================================
    // UPDATE
    // ==================================================

    test("updates external factor", async () => {
      const response = await request(app)
        .patch(`/api/v1/external-factors/${factorId}`)
        .send({
          changePercentage: "7.00",
        });

      assert.equal(response.status, 200);

      assert.equal(response.body.data.changePercentage, 7);
    });

    // ==================================================
    // ARCHIVE
    // ==================================================

    test("archives external factor", async () => {
      const response = await request(app).delete(
        `/api/v1/external-factors/${factorId}`,
      );

      assert.equal(response.status, 200);

      const factor = await prisma.externalFactor.findUnique({
        where: {
          id: factorId,
        },
      });

      assert.equal(factor.isActive, false);
    });
  },
);
