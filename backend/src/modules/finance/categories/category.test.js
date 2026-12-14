import { describe, test, before, after } from "node:test";

import assert from "node:assert/strict";
import request from "supertest";

import app from "../../../app.js";
import prisma from "../../../config/database.js";

let testUser;
let testWorkspace;
let createdCategoryId;

describe("CATEGORY API TESTS", { concurrency: false }, () => {
  before(async () => {
    await prisma.$connect();

    testUser = await prisma.user.create({
      data: {
        email: `category-test-${Date.now()}@walletwise.test`,
      },
    });

    testWorkspace = await prisma.workspace.create({
      data: {
        name: "Category Test Workspace",

        memberships: {
          create: {
            userId: testUser.id,
            role: "OWNER",
          },
        },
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

  test("POST /api/v1/categories should create a category", async () => {
    const response = await request(app).post("/api/v1/categories").send({
      name: "Groceries",
      description: "Food and household groceries",
      categoryType: "EXPENSE",
    });

    assert.equal(response.status, 201);

    assert.equal(response.body.success, true);

    assert.equal(response.body.data.name, "Groceries");

    createdCategoryId = response.body.data.id;

    assert.ok(createdCategoryId);
  });

  test("GET /api/v1/categories should return categories", async () => {
    const response = await request(app).get("/api/v1/categories");

    assert.equal(response.status, 200);

    assert.ok(Array.isArray(response.body.data));
  });

  test("GET /api/v1/categories/:categoryId should return one category", async () => {
    const response = await request(app).get(
      `/api/v1/categories/${createdCategoryId}`,
    );

    assert.equal(response.status, 200);

    assert.equal(response.body.data.id, createdCategoryId);
  });

  test("PATCH /api/v1/categories/:categoryId should update category", async () => {
    const response = await request(app)
      .patch(`/api/v1/categories/${createdCategoryId}`)
      .send({
        name: "Food & Groceries",
      });

    assert.equal(response.status, 200);

    assert.equal(response.body.data.name, "Food & Groceries");
  });

  test("POST /api/v1/categories should reject invalid data", async () => {
    const response = await request(app).post("/api/v1/categories").send({
      name: "",
      categoryType: "BANANA",
    });

    assert.equal(response.status, 400);
  });

  test("DELETE /api/v1/categories/:categoryId should archive category", async () => {
    const response = await request(app).delete(
      `/api/v1/categories/${createdCategoryId}`,
    );

    assert.equal(response.status, 200);

    assert.equal(response.body.data.isActive, false);
  });
});
