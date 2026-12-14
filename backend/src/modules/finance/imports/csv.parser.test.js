import { describe, test } from "node:test";

import assert from "node:assert/strict";

import { parseCsvStatement } from "./csv.parser.js";

// CSV PARSER TESTS

describe("CSV STATEMENT PARSER", () => {
  // ==================================================
  // NORMAL ISO DATE
  // ==================================================

  test("should parse a normal YYYY-MM-DD transaction", () => {
    const csv = `
Date,Description,Amount
2026-10-01,CHECKERS MIDRAND,-850.25
`.trim();

    const result = parseCsvStatement(Buffer.from(csv));

    assert.equal(result.rows.length, 1);

    assert.equal(result.errors.length, 0);

    const row = result.rows[0];

    assert.equal(row.description, "CHECKERS MIDRAND");

    assert.equal(row.amount, "850.25");

    assert.equal(row.direction, "OUTFLOW");

    assert.equal(row.bookedAt.toISOString(), "2026-10-01T00:00:00.000Z");
  });

  // ==================================================
  // SOUTH AFRICAN DATE
  // ==================================================

  test("should parse DD/MM/YYYY date", () => {
    const csv = `
Date,Description,Amount
18/10/2026,CHECKERS MIDRAND,-250.00
`.trim();

    const result = parseCsvStatement(Buffer.from(csv));

    assert.equal(result.rows.length, 1);

    assert.equal(result.errors.length, 0);

    assert.equal(
      result.rows[0].bookedAt.toISOString(),
      "2026-10-18T00:00:00.000Z",
    );
  });

  // ==================================================
  // INVALID DAY
  //
  // This is the bug we discovered:
  //
  // 32/10/2026 must NOT become 1 November.
  // ==================================================

  test("should reject 32 October instead of rolling into November", () => {
    const csv = `
Date,Description,Amount
32/10/2026,CHECKERS INVALID DATE,-120.00
`.trim();

    const result = parseCsvStatement(Buffer.from(csv));

    assert.equal(result.rows.length, 0);

    assert.equal(result.errors.length, 1);

    assert.equal(result.errors[0].message, "Invalid date: 32/10/2026");
  });

  // ==================================================
  // INVALID MONTH
  // ==================================================

  test("should reject month 13", () => {
    const csv = `
Date,Description,Amount
15/13/2026,CHECKERS INVALID MONTH,-120.00
`.trim();

    const result = parseCsvStatement(Buffer.from(csv));

    assert.equal(result.rows.length, 0);

    assert.equal(result.errors.length, 1);

    assert.equal(result.errors[0].message, "Invalid date: 15/13/2026");
  });

  // ==================================================
  // INVALID FEBRUARY DATE
  // ==================================================

  test("should reject impossible February date", () => {
    const csv = `
Date,Description,Amount
30/02/2026,CHECKERS INVALID FEBRUARY,-120.00
`.trim();

    const result = parseCsvStatement(Buffer.from(csv));

    assert.equal(result.rows.length, 0);

    assert.equal(result.errors.length, 1);

    assert.equal(result.errors[0].message, "Invalid date: 30/02/2026");
  });

  // ==================================================
  // VALID LEAP YEAR
  // ==================================================

  test("should accept 29 February in a leap year", () => {
    const csv = `
Date,Description,Amount
29/02/2028,CHECKERS LEAP YEAR,-120.00
`.trim();

    const result = parseCsvStatement(Buffer.from(csv));

    assert.equal(result.errors.length, 0);

    assert.equal(result.rows.length, 1);

    assert.equal(
      result.rows[0].bookedAt.toISOString(),
      "2028-02-29T00:00:00.000Z",
    );
  });

  // ==================================================
  // INVALID NON-LEAP YEAR
  // ==================================================

  test("should reject 29 February in a non-leap year", () => {
    const csv = `
Date,Description,Amount
29/02/2026,CHECKERS INVALID LEAP DAY,-120.00
`.trim();

    const result = parseCsvStatement(Buffer.from(csv));

    assert.equal(result.rows.length, 0);

    assert.equal(result.errors.length, 1);
  });

  // ==================================================
  // MISSING DESCRIPTION
  // ==================================================

  test("should reject missing description", () => {
    const csv = `
Date,Description,Amount
2026-10-19,,-75.00
`.trim();

    const result = parseCsvStatement(Buffer.from(csv));

    assert.equal(result.rows.length, 0);

    assert.equal(result.errors.length, 1);

    assert.equal(result.errors[0].message, "Description is missing.");
  });

  // ==================================================
  // INVALID MONEY
  // ==================================================

  test("should reject malformed money value", () => {
    const csv = `
Date,Description,Amount
2026-10-20,INVALID AMOUNT TEST,R12O.00
`.trim();

    const result = parseCsvStatement(Buffer.from(csv));

    assert.equal(result.rows.length, 0);

    assert.equal(result.errors.length, 1);

    assert.equal(result.errors[0].message, "Invalid amount: R12O.00");
  });

  // ==================================================
  // ZERO
  // ==================================================

  test("should reject zero amount", () => {
    const csv = `
Date,Description,Amount
2026-10-21,ZERO AMOUNT TEST,0.00
`.trim();

    const result = parseCsvStatement(Buffer.from(csv));

    assert.equal(result.rows.length, 0);

    assert.equal(result.errors.length, 1);

    assert.equal(result.errors[0].message, "Amount cannot be zero.");
  });

  // ==================================================
  // INFLOW
  // ==================================================

  test("positive amount should become INFLOW", () => {
    const csv = `
Date,Description,Amount
2026-10-01,SALARY COMPANY PAYROLL,32000.00
`.trim();

    const result = parseCsvStatement(Buffer.from(csv));

    assert.equal(result.rows.length, 1);

    assert.equal(result.rows[0].direction, "INFLOW");

    assert.equal(result.rows[0].amount, "32000.00");
  });

  // ==================================================
  // OUTFLOW
  // ==================================================

  test("negative amount should become positive amount with OUTFLOW direction", () => {
    const csv = `
Date,Description,Amount
2026-10-02,CHECKERS MIDRAND,-850.25
`.trim();

    const result = parseCsvStatement(Buffer.from(csv));

    assert.equal(result.rows[0].direction, "OUTFLOW");

    assert.equal(result.rows[0].amount, "850.25");
  });

  // ==================================================
  // DEBIT / CREDIT FORMAT
  // ==================================================

  test("should support separate Debit and Credit columns", () => {
    const csv = `
Date,Description,Debit,Credit
2026-10-01,SALARY,,32000.00
2026-10-02,CHECKERS,850.25,
`.trim();

    const result = parseCsvStatement(Buffer.from(csv));

    assert.equal(result.rows.length, 2);

    assert.equal(result.errors.length, 0);

    assert.equal(result.rows[0].direction, "INFLOW");

    assert.equal(result.rows[0].amount, "32000.00");

    assert.equal(result.rows[1].direction, "OUTFLOW");

    assert.equal(result.rows[1].amount, "850.25");
  });

  // ==================================================
  // DEBIT AND CREDIT BOTH PRESENT
  // ==================================================

  test("should reject row containing both debit and credit", () => {
    const csv = `
Date,Description,Debit,Credit
2026-10-02,BROKEN BANK ROW,100.00,200.00
`.trim();

    const result = parseCsvStatement(Buffer.from(csv));

    assert.equal(result.rows.length, 0);

    assert.equal(result.errors.length, 1);

    assert.equal(
      result.errors[0].message,
      "Row contains both debit and credit values.",
    );
  });

  // ==================================================
  // REFERENCE + BALANCE
  // ==================================================

  test("should preserve reference and balance columns", () => {
    const csv = `
Date,Description,Amount,Reference,Balance
2026-10-02,CHECKERS MIDRAND,-850.25,CARD 0471,41149.75
`.trim();

    const result = parseCsvStatement(Buffer.from(csv));

    const row = result.rows[0];

    assert.equal(row.reference, "CARD 0471");

    assert.equal(row.balance, "41149.75");
  });

  // ==================================================
  // SOURCE ROW NUMBER
  // ==================================================

  test("should preserve internal and source row numbers", () => {
    const csv = `
Date,Description,Amount
2026-10-01,SALARY,32000.00
2026-10-02,CHECKERS,-500.00
`.trim();

    const result = parseCsvStatement(Buffer.from(csv));

    assert.equal(result.rows[0].rowNumber, 1);

    assert.equal(result.rows[0].sourceRowNumber, 2);

    assert.equal(result.rows[1].rowNumber, 2);

    assert.equal(result.rows[1].sourceRowNumber, 3);
  });
});
