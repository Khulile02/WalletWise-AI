import { describe, test, before, after } from "node:test";

import assert from "node:assert/strict";
import request from "supertest";

import app from "../../../app.js";
import prisma from "../../../config/database.js";

let user;
let workspace;

describe(
  "COACH API TESTS",
  {
    concurrency: false,
  },
  () => {
    before(async () => {
      await prisma.$connect();

      user = await prisma.user.create({
        data: {
          email: `coach-test-${Date.now()}@walletwise.test`,
        },
      });

      workspace = await prisma.workspace.create({
        data: {
          name: "Coach Test Workspace",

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

    test("GET coach status should return configuration", async () => {
      const response = await request(app).get("/api/v1/coach/status");

      assert.equal(response.status, 200);

      assert.equal(response.body.success, true);

      assert.equal(response.body.data.provider, "GROQ");

      assert.equal(typeof response.body.data.configured, "boolean");

      assert.ok(response.body.data.model);
    });

    test("POST coach message should reject empty message", async () => {
      const response = await request(app).post("/api/v1/coach/message").send({
        year: 2026,

        month: 10,

        message: "",
      });

      assert.equal(response.status, 400);
    });

    test("POST coach message should reject invalid month", async () => {
      const response = await request(app).post("/api/v1/coach/message").send({
        year: 2026,

        month: 13,

        message: "How am I doing?",
      });

      assert.equal(response.status, 400);
    });
  },
);
