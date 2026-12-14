import { describe, test } from "node:test";

import assert from "node:assert/strict";

import { analyzeStatementRows } from "./statement.service.js";

import { buildStatementApproval } from "./statement.approval.service.js";

// TEST WORKSPACE DATA

const categories = [
  {
    id: "11111111-1111-4111-8111-111111111111",

    name: "Groceries",
  },

  {
    id: "22222222-2222-4222-8222-222222222222",

    name: "Dining & Takeaways",
  },

  {
    id: "33333333-3333-4333-8333-333333333333",

    name: "Salary",
  },
];

const merchants = [];

const account = {
  id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",

  name: "Test Current Account",
};

// TESTS

describe("STATEMENT APPROVAL", () => {
  test("should automatically approve safe deterministic rows", () => {
    const analysis = analyzeStatementRows({
      categories,

      merchants,

      sourceBank: "FNB",

      transactions: [
        {
          bookedAt: new Date("2026-10-01"),

          description: "SALARY PAYROLL",

          amount: "32000.00",

          direction: "INFLOW",
        },

        {
          bookedAt: new Date("2026-10-02"),

          description: "CHECKERS MIDRAND",

          amount: "850.25",

          direction: "OUTFLOW",
        },
      ],
    });

    const result = buildStatementApproval({
      analysis,

      decisions: [],

      categories,

      account,
    });

    assert.equal(result.readyForImport, true);

    assert.equal(result.summary.automaticallyApproved, 2);

    assert.equal(result.summary.importReadyCount, 2);
  });

  test("should require review for unknown spending", () => {
    const analysis = analyzeStatementRows({
      categories,

      merchants,

      transactions: [
        {
          bookedAt: new Date("2026-10-03"),

          description: "UNKNOWN SHOP XYZ",

          amount: "189.90",

          direction: "OUTFLOW",
        },
      ],
    });

    const result = buildStatementApproval({
      analysis,

      decisions: [],

      categories,

      account,
    });

    assert.equal(result.readyForImport, false);

    assert.equal(result.summary.unresolvedCount, 1);

    assert.equal(result.unresolvedRows[0].code, "CATEGORY_REQUIRED");
  });

  test("should accept explicit user category for unknown spending", () => {
    const analysis = analyzeStatementRows({
      categories,

      merchants,

      transactions: [
        {
          bookedAt: new Date("2026-10-03"),

          description: "MCDONALDS MIDRAND",

          amount: "189.90",

          direction: "OUTFLOW",
        },
      ],
    });

    const result = buildStatementApproval({
      analysis,

      categories,

      account,

      decisions: [
        {
          rowNumber: 1,

          action: "IMPORT",

          categoryId: "22222222-2222-4222-8222-222222222222",

          merchantName: "McDonald's",
        },
      ],
    });

    assert.equal(result.readyForImport, true);

    assert.equal(result.summary.userApproved, 1);

    assert.equal(
      result.importReadyTransactions[0].categoryName,
      "Dining & Takeaways",
    );

    assert.equal(result.importReadyTransactions[0].merchantName, "McDonald's");

    assert.equal(result.importReadyTransactions[0].approvalSource, "USER");
  });

  test("confirmed transfers must not become normal transactions", () => {
    const analysis = analyzeStatementRows({
      categories,

      merchants,

      transactions: [
        {
          bookedAt: new Date("2026-10-07"),

          description: "TRANSFER TO OWN SAVINGS",

          amount: "5000.00",

          direction: "OUTFLOW",
        },

        {
          bookedAt: new Date("2026-10-07"),

          description: "TRANSFER FROM CURRENT ACCOUNT",

          amount: "5000.00",

          direction: "INFLOW",
        },
      ],
    });

    const result = buildStatementApproval({
      analysis,

      categories,

      account,

      decisions: [
        {
          rowNumber: 1,

          action: "CONFIRM_TRANSFER",
        },

        {
          rowNumber: 2,

          action: "CONFIRM_TRANSFER",
        },
      ],
    });

    assert.equal(result.readyForImport, true);

    assert.equal(result.importReadyTransactions.length, 0);

    assert.equal(result.confirmedTransfers.length, 2);

    assert.equal(
      result.confirmedTransfers[0].financialTreatment,
      "CONFIRMED_TRANSFER",
    );
  });

  test("ignored row should not be imported", () => {
    const analysis = analyzeStatementRows({
      categories,

      merchants,

      transactions: [
        {
          bookedAt: new Date("2026-10-03"),

          description: "POS PURCHASE XYZ",

          amount: "375.00",

          direction: "OUTFLOW",
        },
      ],
    });

    const result = buildStatementApproval({
      analysis,

      categories,

      account,

      decisions: [
        {
          rowNumber: 1,

          action: "IGNORE",
        },
      ],
    });

    assert.equal(result.readyForImport, true);

    assert.equal(result.importReadyTransactions.length, 0);

    assert.equal(result.ignoredRows.length, 1);
  });
});
