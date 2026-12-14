import { describe, test, before, after } from "node:test";

import assert from "node:assert/strict";
import request from "supertest";

import app from "../../../app.js";
import prisma from "../../../config/database.js";

let testUser;
let testWorkspace;
let testCategory;
let createdMerchantId;

describe("MERCHANT API TESTS", { concurrency: false }, () => {
  before(async () => {
    await prisma.$connect();

    testUser = await prisma.user.create({
      data: {
        email: `merchant-test-${Date.now()}@walletwise.test`,
      },
    });

    testWorkspace = await prisma.workspace.create({
      data: {
        name: "Merchant Test Workspace",

        memberships: {
          create: {
            userId: testUser.id,
            role: "OWNER",
          },
        },
      },
    });

    testCategory = await prisma.category.create({
      data: {
        workspaceId: testWorkspace.id,

        name: "Groceries",

        categoryType: "EXPENSE",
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

  test("POST /api/v1/merchants should create merchant", async () => {
    const response = await request(app).post("/api/v1/merchants").send({
      name: "Checkers",

      defaultCategoryId: testCategory.id,
    });

    assert.equal(response.status, 201);

    assert.equal(response.body.data.name, "Checkers");

    assert.equal(response.body.data.normalizedName, "checkers");

    createdMerchantId = response.body.data.id;

    assert.ok(createdMerchantId);
  });

  test("GET /api/v1/merchants should return merchants", async () => {
    const response = await request(app).get("/api/v1/merchants");

    assert.equal(response.status, 200);

    assert.ok(Array.isArray(response.body.data));
  });

  test("GET /api/v1/merchants/:merchantId should return merchant", async () => {
    const response = await request(app).get(
      `/api/v1/merchants/${createdMerchantId}`,
    );

    assert.equal(response.status, 200);

    assert.equal(response.body.data.id, createdMerchantId);
  });

  test("PATCH /api/v1/merchants/:merchantId should update merchant", async () => {
    const response = await request(app)
      .patch(`/api/v1/merchants/${createdMerchantId}`)
      .send({
        name: "Checkers Hyper",
      });

    assert.equal(response.status, 200);

    assert.equal(response.body.data.name, "Checkers Hyper");
  });

  test("POST /api/v1/merchants should reject invalid data", async () => {
    const response = await request(app).post("/api/v1/merchants").send({
      name: "",
    });

    assert.equal(response.status, 400);
  });

  test("DELETE /api/v1/merchants/:merchantId should archive merchant", async () => {
    const response = await request(app).delete(
      `/api/v1/merchants/${createdMerchantId}`,
    );

    assert.equal(response.status, 200);

    assert.equal(response.body.data.isActive, false);
  });
});
