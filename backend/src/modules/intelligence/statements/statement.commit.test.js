import { describe, test, before, after } from "node:test";

import assert from "node:assert/strict";

import request from "supertest";

import app from "../../../app.js";

import prisma from "../../../config/database.js";

// CONFIG

const WORKSPACE_ID = process.env.DEV_WORKSPACE_ID;

const ACCOUNT_ID =
  process.env.TEST_STATEMENT_ACCOUNT_ID ||
  "fe53124c-d4e3-4c00-a65f-27943bcd7a4c";

const DINING_CATEGORY_ID =
  process.env.TEST_DINING_CATEGORY_ID || "9a89d8fc-0771-437f-ab5d-fbe4c045d834";

// UNIQUE TEST DATA

const TEST_RUN_ID = `COMMIT-TEST-${Date.now()}`;

const SALARY_DESCRIPTION = `SALARY ${TEST_RUN_ID}`;

const CHECKERS_DESCRIPTION = `CHECKERS MIDRAND ${TEST_RUN_ID}`;

const MCDONALDS_DESCRIPTION = `MCDONALDS MIDRAND ${TEST_RUN_ID}`;

const TRANSFER_OUT_DESCRIPTION = `TRANSFER TO OWN SAVINGS ${TEST_RUN_ID}`;

const TRANSFER_IN_DESCRIPTION = `TRANSFER FROM CURRENT ACCOUNT ${TEST_RUN_ID}`;

// BODY

const buildCommitBody = () => {
  return {
    sourceBank: "FNB",

    accountId: ACCOUNT_ID,

    transactions: [
      {
        bookedAt: "2026-10-20",

        description: SALARY_DESCRIPTION,

        amount: "32123.45",

        direction: "INFLOW",
      },

      {
        bookedAt: "2026-10-21",

        description: CHECKERS_DESCRIPTION,

        amount: "876.54",

        direction: "OUTFLOW",
      },

      {
        bookedAt: "2026-10-22",

        description: MCDONALDS_DESCRIPTION,

        amount: "187.65",

        direction: "OUTFLOW",
      },

      {
        bookedAt: "2026-10-23",

        description: TRANSFER_OUT_DESCRIPTION,

        amount: "4321.00",

        direction: "OUTFLOW",
      },

      {
        bookedAt: "2026-10-23",

        description: TRANSFER_IN_DESCRIPTION,

        amount: "4321.00",

        direction: "INFLOW",
      },
    ],

    decisions: [
      // =================================================
      // USER ACCEPTS DINING CATEGORY
      // =================================================

      {
        rowNumber: 3,

        action: "IMPORT",

        categoryId: DINING_CATEGORY_ID,

        merchantName: "McDonald's",
      },

      // =================================================
      // CONFIRM TRANSFERS
      // =================================================

      {
        rowNumber: 4,

        action: "CONFIRM_TRANSFER",
      },

      {
        rowNumber: 5,

        action: "CONFIRM_TRANSFER",
      },
    ],
  };
};

// CLEANUP
//
// Transaction has no workspaceId.
//
// Scope workspace through Account relation.

const cleanupTestTransactions = async () => {
  if (!WORKSPACE_ID) {
    return;
  }

  await prisma.transaction.deleteMany({
    where: {
      account: {
        workspaceId: WORKSPACE_ID,
      },

      OR: [
        {
          description: SALARY_DESCRIPTION,
        },

        {
          description: CHECKERS_DESCRIPTION,
        },

        {
          description: MCDONALDS_DESCRIPTION,
        },

        {
          description: TRANSFER_OUT_DESCRIPTION,
        },

        {
          description: TRANSFER_IN_DESCRIPTION,
        },
      ],
    },
  });
};

// TEST SUITE

describe(
  "STATEMENT COMMIT API",
  {
    concurrency: false,
  },
  () => {
    // ==================================================
    // BEFORE
    // ==================================================

    before(async () => {
      await prisma.$connect();

      assert.ok(
        WORKSPACE_ID,
        "DEV_WORKSPACE_ID must be configured before running statement commit tests.",
      );

      // ===============================================
      // ACCOUNT
      // ===============================================

      const account = await prisma.account.findFirst({
        where: {
          id: ACCOUNT_ID,

          workspaceId: WORKSPACE_ID,
        },

        select: {
          id: true,

          name: true,
        },
      });

      assert.ok(
        account,
        `Account ${ACCOUNT_ID} was not found in workspace ${WORKSPACE_ID}.`,
      );

      // ===============================================
      // CATEGORY
      // ===============================================

      const category = await prisma.category.findFirst({
        where: {
          id: DINING_CATEGORY_ID,

          workspaceId: WORKSPACE_ID,
        },

        select: {
          id: true,

          name: true,
        },
      });

      assert.ok(
        category,
        `Dining category ${DINING_CATEGORY_ID} was not found in workspace ${WORKSPACE_ID}.`,
      );

      await cleanupTestTransactions();
    });

    // ==================================================
    // AFTER
    // ==================================================

    after(async () => {
      await cleanupTestTransactions();

      await prisma.$disconnect();
    });

    // ==================================================
    // FIRST COMMIT
    // ==================================================

    test("POST /statements/commit should create approved transactions", async () => {
      const response = await request(app)
        .post("/api/v1/statements/commit")
        .send(buildCommitBody());

      if (response.status !== 201) {
        console.error("\nSTATEMENT COMMIT TEST FAILED");

        console.error("Status:", response.status);

        console.error("Body:", JSON.stringify(response.body, null, 2));
      }

      assert.equal(response.status, 201);

      assert.equal(response.body.success, true);

      assert.equal(response.body.data.committed, true);

      // ===============================================
      // Salary
      // Checkers
      // McDonald's
      // ===============================================

      assert.equal(response.body.data.summary.approvedNormalTransactions, 3);

      assert.equal(response.body.data.summary.createdTransactions, 3);

      assert.equal(response.body.data.summary.duplicatesSkipped, 0);

      assert.equal(response.body.data.summary.confirmedTransfersExcluded, 2);
    });

    // ==================================================
    // VERIFY DATABASE
    // ==================================================

    test("commit should persist only normal financial transactions", async () => {
      const transactions = await prisma.transaction.findMany({
        where: {
          account: {
            workspaceId: WORKSPACE_ID,
          },

          accountId: ACCOUNT_ID,

          description: {
            in: [
              SALARY_DESCRIPTION,
              CHECKERS_DESCRIPTION,
              MCDONALDS_DESCRIPTION,
              TRANSFER_OUT_DESCRIPTION,
              TRANSFER_IN_DESCRIPTION,
            ],
          },
        },

        orderBy: {
          bookedAt: "asc",
        },

        select: {
          id: true,

          accountId: true,

          categoryId: true,

          merchantId: true,

          merchantName: true,

          description: true,

          amount: true,

          direction: true,

          status: true,

          bookedAt: true,
        },
      });

      // ===============================================
      // ONLY THREE NORMAL TRANSACTIONS
      // ===============================================

      assert.equal(transactions.length, 3);

      const descriptions = transactions.map(
        (transaction) => transaction.description,
      );

      assert.ok(descriptions.includes(SALARY_DESCRIPTION));

      assert.ok(descriptions.includes(CHECKERS_DESCRIPTION));

      assert.ok(descriptions.includes(MCDONALDS_DESCRIPTION));

      // ===============================================
      // TRANSFERS MUST NOT BE ORDINARY TRANSACTIONS
      // ===============================================

      assert.equal(descriptions.includes(TRANSFER_OUT_DESCRIPTION), false);

      assert.equal(descriptions.includes(TRANSFER_IN_DESCRIPTION), false);
    });

    // ==================================================
    // SECOND COMMIT
    //
    // EXACT SAME BODY
    // ==================================================

    test("committing same statement again should skip duplicates", async () => {
      const response = await request(app)
        .post("/api/v1/statements/commit")
        .send(buildCommitBody());

      if (response.status !== 201) {
        console.error("\nSECOND COMMIT FAILED");

        console.error("Status:", response.status);

        console.error("Body:", JSON.stringify(response.body, null, 2));
      }

      assert.equal(response.status, 201);

      assert.equal(response.body.success, true);

      assert.equal(response.body.data.summary.createdTransactions, 0);

      assert.equal(response.body.data.summary.duplicatesSkipped, 3);

      assert.equal(response.body.data.summary.confirmedTransfersExcluded, 2);
    });

    // ==================================================
    // VERIFY NO DUPLICATE INFLATION
    // ==================================================

    test("duplicate commit should not inflate database transaction count", async () => {
      const count = await prisma.transaction.count({
        where: {
          account: {
            workspaceId: WORKSPACE_ID,
          },

          accountId: ACCOUNT_ID,

          description: {
            in: [
              SALARY_DESCRIPTION,
              CHECKERS_DESCRIPTION,
              MCDONALDS_DESCRIPTION,
            ],
          },
        },
      });

      assert.equal(count, 3);
    });

    // ==================================================
    // UNRESOLVED TRANSFER
    // ==================================================

    test("commit should reject statement when transfer rows remain unresolved", async () => {
      const body = {
        sourceBank: "FNB",

        accountId: ACCOUNT_ID,

        transactions: [
          {
            bookedAt: "2026-10-24",

            description: `TRANSFER TO OWN SAVINGS UNRESOLVED ${TEST_RUN_ID}`,

            amount: "2222.00",

            direction: "OUTFLOW",
          },

          {
            bookedAt: "2026-10-24",

            description: `TRANSFER FROM CURRENT ACCOUNT UNRESOLVED ${TEST_RUN_ID}`,

            amount: "2222.00",

            direction: "INFLOW",
          },
        ],

        decisions: [],
      };

      const response = await request(app)
        .post("/api/v1/statements/commit")
        .send(body);

      assert.equal(response.status, 409);

      assert.equal(response.body.success, false);
    });
  },
);
