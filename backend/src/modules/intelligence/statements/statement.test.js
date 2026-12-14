import { describe, test } from "node:test";

import assert from "node:assert/strict";

import { analyzeStatementRows } from "./statement.service.js";

// TEST CATEGORIES

const categories = [
  {
    id: "groceries-category",

    name: "Groceries",
  },

  {
    id: "fuel-category",

    name: "Fuel",
  },

  {
    id: "subscriptions-category",

    name: "Subscriptions",
  },

  {
    id: "transport-category",

    name: "Transport",
  },

  {
    id: "salary-category",

    name: "Salary",
  },

  // ====================================================
  // REQUIRED BY NEW RULE TESTS
  // ====================================================

  {
    id: "shopping-category",

    name: "Shopping",
  },

  {
    id: "dining-category",

    name: "Dining & Takeaways",
  },
];

// TEST MERCHANTS

const merchants = [
  {
    id: "known-netflix",

    name: "Netflix",
  },
];

// STATEMENT INTELLIGENCE

describe("STATEMENT INTELLIGENCE", () => {
  // ==================================================
  // CHECKERS
  // ==================================================

  test("should recognise Checkers as Groceries", () => {
    const result = analyzeStatementRows({
      categories,

      merchants,

      transactions: [
        {
          bookedAt: new Date("2026-10-01"),

          description: "CHECKERS MIDRAND",

          amount: "850.25",

          direction: "OUTFLOW",
        },
      ],
    });

    const row = result.transactions[0];

    assert.equal(row.suggestedCategory.name, "Groceries");

    assert.equal(row.financialTreatment, "SPENDING");

    assert.equal(row.reviewRequired, false);
  });

  // ==================================================
  // NETFLIX
  // ==================================================

  test("should recognise Netflix", () => {
    const result = analyzeStatementRows({
      categories,

      merchants,

      transactions: [
        {
          bookedAt: new Date("2026-10-25"),

          description: "NETFLIX.COM",

          amount: "199.00",

          direction: "OUTFLOW",
        },
      ],
    });

    const row = result.transactions[0];

    assert.equal(row.detectedMerchant.name, "Netflix");

    assert.equal(row.suggestedCategory.name, "Subscriptions");
  });

  // ==================================================
  // DUPLICATES
  // ==================================================

  test("should detect duplicates", () => {
    const transaction = {
      bookedAt: new Date("2026-10-05"),

      description: "ENGEN KYALAMI",

      amount: "500.00",

      direction: "OUTFLOW",
    };

    const result = analyzeStatementRows({
      categories,

      merchants,

      transactions: [
        transaction,

        {
          ...transaction,
        },
      ],
    });

    assert.equal(result.summary.duplicateCandidates, 2);
  });

  // ==================================================
  // TRANSFER
  // ==================================================

  test("matched transfer should not count as income or spending", () => {
    const result = analyzeStatementRows({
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

    assert.equal(result.summary.rawInflow, "5000.00");

    assert.equal(result.summary.rawOutflow, "5000.00");

    assert.equal(result.summary.income, "0.00");

    assert.equal(result.summary.spending, "0.00");

    assert.equal(result.summary.transferIn, "5000.00");

    assert.equal(result.summary.transferOut, "5000.00");

    assert.equal(result.categorySummary.length, 0);
  });

  // ==================================================
  // UNKNOWN SPENDING
  // ==================================================

  test("unknown spending should require review", () => {
    const result = analyzeStatementRows({
      categories,

      merchants,

      transactions: [
        {
          bookedAt: new Date("2026-10-10"),

          description: "POS PURCHASE XYZ 837291",

          amount: "275.00",

          direction: "OUTFLOW",
        },
      ],
    });

    const row = result.transactions[0];

    assert.equal(row.financialTreatment, "SPENDING");

    assert.equal(row.suggestedCategory, null);

    assert.equal(row.reviewRequired, true);
  });

  // ==================================================
  // TAKEALOT TYPO
  //
  // TAKEALT should be handled by deterministic rules.
  // It should NOT need AI.
  // ==================================================

  test("should recognise TAKEALT typo as Takealot Shopping", () => {
    const result = analyzeStatementRows({
      categories,

      merchants,

      transactions: [
        {
          bookedAt: new Date("2026-10-08"),

          description: "TAKEALT ONLINE ORDER",

          amount: "799.99",

          direction: "OUTFLOW",
        },
      ],
    });

    const row = result.transactions[0];

    assert.ok(row.detectedMerchant);

    assert.equal(row.detectedMerchant.name, "Takealot");

    assert.equal(row.detectedMerchant.source, "RULE");

    assert.ok(row.suggestedCategory);

    assert.equal(row.suggestedCategory.name, "Shopping");

    assert.equal(row.suggestedCategory.source, "RULE");

    assert.equal(row.financialTreatment, "SPENDING");

    assert.equal(row.reviewRequired, false);

    assert.equal(row.aiSuggestion, null);
  });

  // ==================================================
  // MCDONALD'S TYPO
  //
  // MCDONLDS should now be deterministic.
  // ==================================================

  test("should recognise MCDONLDS typo as McDonald's", () => {
    const result = analyzeStatementRows({
      categories,

      merchants,

      transactions: [
        {
          bookedAt: new Date("2026-10-05"),

          description: "MCDONLDS MIDRAND",

          amount: "189.90",

          direction: "OUTFLOW",
        },
      ],
    });

    const row = result.transactions[0];

    assert.ok(row.detectedMerchant);

    assert.equal(row.detectedMerchant.name, "McDonald's");

    assert.equal(row.detectedMerchant.source, "RULE");

    assert.ok(row.suggestedCategory);

    assert.equal(row.suggestedCategory.name, "Dining & Takeaways");

    assert.equal(row.financialTreatment, "SPENDING");

    assert.equal(row.reviewRequired, false);

    assert.equal(row.aiSuggestion, null);
  });

  // ==================================================
  // UBER EATS
  //
  // Must match Dining before generic Uber/Transport.
  // ==================================================

  test("should classify Uber Eats as Dining before generic Uber rule", () => {
    const result = analyzeStatementRows({
      categories,

      merchants,

      transactions: [
        {
          bookedAt: new Date("2026-10-08"),

          description: "UBER EATS DINNER",

          amount: "289.40",

          direction: "OUTFLOW",
        },
      ],
    });

    const row = result.transactions[0];

    assert.ok(row.detectedMerchant);

    assert.equal(row.detectedMerchant.name, "Uber Eats");

    assert.ok(row.suggestedCategory);

    assert.equal(row.suggestedCategory.name, "Dining & Takeaways");

    assert.notEqual(row.suggestedCategory.name, "Transport");

    assert.equal(row.financialTreatment, "SPENDING");

    assert.equal(row.reviewRequired, false);
  });

  // ==================================================
  // PICK N PAY COMPACT BANK NAME
  // ==================================================

  test("should recognise compact PICKNPAY bank description", () => {
    const result = analyzeStatementRows({
      categories,

      merchants,

      transactions: [
        {
          bookedAt: new Date("2026-10-06"),

          description: "PICKNPAY KYLMI",

          amount: "642.30",

          direction: "OUTFLOW",
        },
      ],
    });

    const row = result.transactions[0];

    assert.equal(row.detectedMerchant.name, "Pick n Pay");

    assert.equal(row.suggestedCategory.name, "Groceries");

    assert.equal(row.reviewRequired, false);
  });

  // ==================================================
  // NANDO'S WITHOUT APOSTROPHE
  // ==================================================

  test("should recognise NANDOS without apostrophe", () => {
    const result = analyzeStatementRows({
      categories,

      merchants,

      transactions: [
        {
          bookedAt: new Date("2026-10-07"),

          description: "NANDOS MALL AFRCA",

          amount: "245.00",

          direction: "OUTFLOW",
        },
      ],
    });

    const row = result.transactions[0];

    assert.equal(row.detectedMerchant.name, "Nando's");

    assert.equal(row.suggestedCategory.name, "Dining & Takeaways");

    assert.equal(row.reviewRequired, false);
  });
});
