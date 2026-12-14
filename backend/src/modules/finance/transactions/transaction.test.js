import { describe, test, before, after } from "node:test";

import assert from "node:assert/strict";
import request from "supertest";

import app from "../../../app.js";
import prisma from "../../../config/database.js";

let testUser;
let testWorkspace;
let testAccount;
let testCategory;
let testMerchant;

let otherUser;
let otherWorkspace;
let otherCategory;

let createdTransactionId;

describe("TRANSACTION API TESTS", { concurrency: false }, () => {
  before(async () => {
    await prisma.$connect();

    // CREATE TEST USER
    testUser = await prisma.user.create({
      data: {
        email: `transaction-test-${Date.now()}@walletwise.test`,
      },
    });

    // CREATE TEST WORKSPACE
    testWorkspace = await prisma.workspace.create({
      data: {
        name: "Transaction Test Workspace",

        memberships: {
          create: {
            userId: testUser.id,

            role: "OWNER",
          },
        },
      },
    });

    // CREATE TEST ACCOUNT
    testAccount = await prisma.account.create({
      data: {
        workspaceId: testWorkspace.id,

        name: "FNB Test Account",

        institution: "FNB",

        accountType: "CURRENT",

        currency: "ZAR",
      },
    });

    // CREATE CATEGORY
    testCategory = await prisma.category.create({
      data: {
        workspaceId: testWorkspace.id,

        name: "Groceries",

        description: "Food and household groceries",

        categoryType: "EXPENSE",
      },
    });

    // CREATE MERCHANT
    testMerchant = await prisma.merchant.create({
      data: {
        workspaceId: testWorkspace.id,

        name: "Checkers",

        normalizedName: "checkers",

        defaultCategoryId: testCategory.id,
      },
    });

    // CREATE ANOTHER USER
    otherUser = await prisma.user.create({
      data: {
        email: `transaction-other-${Date.now()}@walletwise.test`,
      },
    });

    // CREATE ANOTHER WORKSPACE
    otherWorkspace = await prisma.workspace.create({
      data: {
        name: "Other Workspace",

        memberships: {
          create: {
            userId: otherUser.id,

            role: "OWNER",
          },
        },
      },
    });

    // CREATE CATEGORY IN OTHER WORKSPACE
    otherCategory = await prisma.category.create({
      data: {
        workspaceId: otherWorkspace.id,

        name: "Private Category",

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

    if (otherWorkspace) {
      await prisma.workspace.delete({
        where: {
          id: otherWorkspace.id,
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

    if (otherUser) {
      await prisma.user.delete({
        where: {
          id: otherUser.id,
        },
      });
    }

    delete process.env.DEV_WORKSPACE_ID;

    await prisma.$disconnect();
  });

  test("POST should create transaction with merchant and category", async () => {
    const response = await request(app).post("/api/v1/transactions").send({
      accountId: testAccount.id,

      categoryId: testCategory.id,

      merchantId: testMerchant.id,

      amount: "850.00",

      description: "Groceries at Checkers",

      direction: "OUTFLOW",

      status: "POSTED",

      bookedAt: "2026-10-08",
    });

    assert.equal(response.status, 201);

    assert.equal(response.body.success, true);

    assert.equal(response.body.data.category.name, "Groceries");

    assert.equal(response.body.data.merchant.name, "Checkers");

    assert.equal(response.body.data.merchantName, "Checkers");

    createdTransactionId = response.body.data.id;

    assert.ok(createdTransactionId);
  });

  test("POST should automatically use merchant default category", async () => {
    const response = await request(app).post("/api/v1/transactions").send({
      accountId: testAccount.id,

      merchantId: testMerchant.id,

      amount: "250.00",

      description: "Checkers purchase",

      direction: "OUTFLOW",

      bookedAt: "2026-10-08",
    });

    assert.equal(response.status, 201);

    assert.equal(response.body.data.category.id, testCategory.id);

    assert.equal(response.body.data.merchant.name, "Checkers");
  });

  test("GET should return all transactions", async () => {
    const response = await request(app).get("/api/v1/transactions");

    assert.equal(response.status, 200);

    assert.ok(Array.isArray(response.body.data));
  });

  test("GET should return one transaction", async () => {
    const response = await request(app).get(
      `/api/v1/transactions/${createdTransactionId}`,
    );

    assert.equal(response.status, 200);

    assert.equal(response.body.data.id, createdTransactionId);

    assert.equal(response.body.data.category.name, "Groceries");
  });

  test("PATCH should update transaction", async () => {
    const response = await request(app)
      .patch(`/api/v1/transactions/${createdTransactionId}`)
      .send({
        amount: "900.00",

        description: "Updated Checkers groceries",
      });

    assert.equal(response.status, 200);

    assert.equal(response.body.data.amount, "900");
  });

  test("POST should reject invalid transaction", async () => {
    const response = await request(app).post("/api/v1/transactions").send({
      accountId: "not-a-uuid",

      amount: "R500",

      description: "",

      direction: "SIDEWAYS",
    });

    assert.equal(response.status, 400);
  });

  test("POST should reject category from another workspace", async () => {
    const response = await request(app).post("/api/v1/transactions").send({
      accountId: testAccount.id,

      categoryId: otherCategory.id,

      amount: "100.00",

      description: "Invalid category test",

      direction: "OUTFLOW",

      bookedAt: "2026-10-08",
    });

    assert.equal(response.status, 404);

    assert.equal(response.body.message, "Category not found.");
  });

  test("DELETE should delete transaction", async () => {
    const response = await request(app).delete(
      `/api/v1/transactions/${createdTransactionId}`,
    );

    assert.equal(response.status, 200);

    assert.equal(response.body.success, true);

    const transaction = await prisma.transaction.findUnique({
      where: {
        id: createdTransactionId,
      },
    });

    assert.equal(transaction, null);
  });

  test("GET deleted transaction should return 404", async () => {
    const response = await request(app).get(
      `/api/v1/transactions/${createdTransactionId}`,
    );

    assert.equal(response.status, 404);
  });
});
