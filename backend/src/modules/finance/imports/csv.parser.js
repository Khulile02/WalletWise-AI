import { parse } from "csv-parse/sync";

// NORMALIZE HEADER

const normalizeHeader = (value) => {
  return String(value)
    .trim()
    .toLowerCase()
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ");
};

// DETECT CSV DELIMITER

const detectDelimiter = (csvText) => {
  const firstLine =
    csvText.split(/\r?\n/).find((line) => line.trim().length > 0) ?? "";

  const commaCount = (firstLine.match(/,/g) || []).length;

  const semicolonCount = (firstLine.match(/;/g) || []).length;

  const tabCount = (firstLine.match(/\t/g) || []).length;

  if (semicolonCount > commaCount && semicolonCount > tabCount) {
    return ";";
  }

  if (tabCount > commaCount && tabCount > semicolonCount) {
    return "\t";
  }

  return ",";
};

// FIND COLUMN

const findColumn = (headers, aliases) => {
  for (const header of headers) {
    const normalized = normalizeHeader(header);

    if (aliases.includes(normalized)) {
      return header;
    }
  }

  return null;
};

// PARSE MONEY

const parseMoney = (value) => {
  if (value === undefined || value === null || String(value).trim() === "") {
    return null;
  }

  let cleanValue = String(value)
    .trim()
    .replace(/\s/g, "")
    .replace(/R/gi, "")
    .replace(/,/g, "");

  let negative = false;

  if (cleanValue.startsWith("(") && cleanValue.endsWith(")")) {
    negative = true;

    cleanValue = cleanValue.slice(1, -1);
  }

  const number = Number(cleanValue);

  if (!Number.isFinite(number)) {
    throw new Error(`Invalid amount: ${value}`);
  }

  return negative ? -Math.abs(number) : number;
};

// STRICT DATE CREATION
//
// JavaScript normally does this:
//
// 32 October
//      ↓
// 1 November
//
// WalletWise must reject invalid banking dates instead.

const createStrictDate = (year, month, day, originalValue) => {
  const numericYear = Number(year);

  const numericMonth = Number(month);

  const numericDay = Number(day);

  // Basic boundary checks first.
  if (numericYear < 1900 || numericYear > 2200) {
    throw new Error(`Invalid date: ${originalValue}`);
  }

  if (numericMonth < 1 || numericMonth > 12) {
    throw new Error(`Invalid date: ${originalValue}`);
  }

  if (numericDay < 1 || numericDay > 31) {
    throw new Error(`Invalid date: ${originalValue}`);
  }

  const date = new Date(Date.UTC(numericYear, numericMonth - 1, numericDay));

  // Critical validation:
  //
  // Confirm JavaScript did not roll the value into
  // another month/year.
  if (
    date.getUTCFullYear() !== numericYear ||
    date.getUTCMonth() !== numericMonth - 1 ||
    date.getUTCDate() !== numericDay
  ) {
    throw new Error(`Invalid date: ${originalValue}`);
  }

  return date;
};

// PARSE DATE

const parseDate = (value) => {
  if (!value) {
    throw new Error("Transaction date is missing.");
  }

  const cleanValue = String(value).trim();

  // ====================================================
  // YYYY-MM-DD
  // ====================================================

  const isoMatch = cleanValue.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);

  if (isoMatch) {
    const [, year, month, day] = isoMatch;

    return createStrictDate(year, month, day, cleanValue);
  }

  // ====================================================
  // DD/MM/YYYY
  // DD-MM-YYYY
  // DD.MM.YYYY
  // ====================================================

  const southAfricanMatch = cleanValue.match(
    /^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/,
  );

  if (southAfricanMatch) {
    const [, day, month, year] = southAfricanMatch;

    return createStrictDate(year, month, day, cleanValue);
  }

  // ====================================================
  // FALLBACK
  //
  // We keep this for bank exports such as:
  //
  // 18 Oct 2026
  // October 18 2026
  //
  // But reject anything Date cannot parse.
  // ====================================================

  const parsedDate = new Date(cleanValue);

  if (Number.isNaN(parsedDate.getTime())) {
    throw new Error(`Invalid date: ${value}`);
  }

  return parsedDate;
};

// PARSE CSV

export const parseCsvStatement = (buffer) => {
  const csvText = buffer.toString("utf8");

  const delimiter = detectDelimiter(csvText);

  const records = parse(csvText, {
    columns: true,

    skip_empty_lines: true,

    bom: true,

    trim: true,

    delimiter,

    relax_column_count: true,
  });

  if (records.length === 0) {
    return {
      rows: [],

      errors: [],
    };
  }

  const headers = Object.keys(records[0]);

  // ==================================================
  // COMMON BANK HEADERS
  // ==================================================

  const dateColumn = findColumn(headers, [
    "date",
    "transaction date",
    "posted date",
    "posting date",
    "value date",
  ]);

  const descriptionColumn = findColumn(headers, [
    "description",
    "transaction description",
    "details",
    "narrative",
    "memo",
  ]);

  const referenceColumn = findColumn(headers, [
    "reference",
    "transaction reference",
    "ref",
  ]);

  const amountColumn = findColumn(headers, [
    "amount",
    "transaction amount",
    "value",
  ]);

  const debitColumn = findColumn(headers, [
    "debit",
    "withdrawal",
    "withdrawals",
    "money out",
    "paid out",
  ]);

  const creditColumn = findColumn(headers, [
    "credit",
    "deposit",
    "deposits",
    "money in",
    "paid in",
  ]);

  const balanceColumn = findColumn(headers, [
    "balance",
    "running balance",
    "available balance",
    "closing balance",
  ]);

  if (!dateColumn) {
    throw new Error("CSV does not contain a recognised date column.");
  }

  if (!descriptionColumn) {
    throw new Error("CSV does not contain a recognised description column.");
  }

  if (!amountColumn && !debitColumn && !creditColumn) {
    throw new Error(
      "CSV does not contain a recognised amount, debit or credit column.",
    );
  }

  const rows = [];

  const errors = [];

  records.forEach((record, index) => {
    // WalletWise internal row number.
    const rowNumber = index + 1;

    // Real line in original CSV.
    const sourceRowNumber = index + 2;

    try {
      const description = String(record[descriptionColumn] ?? "").trim();

      if (!description) {
        throw new Error("Description is missing.");
      }

      const bookedAt = parseDate(record[dateColumn]);

      let amount;
      let direction;

      // =============================================
      // SIGNED AMOUNT COLUMN
      // =============================================

      if (amountColumn && String(record[amountColumn] ?? "").trim() !== "") {
        const signedAmount = parseMoney(record[amountColumn]);

        if (signedAmount === 0) {
          throw new Error("Amount cannot be zero.");
        }

        direction = signedAmount < 0 ? "OUTFLOW" : "INFLOW";

        amount = Math.abs(signedAmount);
      } else {
        // ===========================================
        // SEPARATE DEBIT / CREDIT COLUMNS
        // ===========================================

        const debit = debitColumn ? parseMoney(record[debitColumn]) : null;

        const credit = creditColumn ? parseMoney(record[creditColumn]) : null;

        const hasDebit = debit !== null && debit !== 0;

        const hasCredit = credit !== null && credit !== 0;

        if (hasDebit && hasCredit) {
          throw new Error("Row contains both debit and credit values.");
        }

        if (hasDebit) {
          direction = "OUTFLOW";

          amount = Math.abs(debit);
        } else if (hasCredit) {
          direction = "INFLOW";

          amount = Math.abs(credit);
        } else {
          throw new Error("Transaction amount is missing.");
        }
      }

      const reference = referenceColumn
        ? String(record[referenceColumn] ?? "").trim() || null
        : null;

      const balance = balanceColumn ? parseMoney(record[balanceColumn]) : null;

      rows.push({
        rowNumber,

        sourceRowNumber,

        bookedAt,

        description,

        reference,

        amount: amount.toFixed(2),

        direction,

        balance: balance === null ? null : balance.toFixed(2),
      });
    } catch (error) {
      errors.push({
        rowNumber,

        sourceRowNumber,

        message: error.message,
      });
    }
  });

  return {
    rows,

    errors,
  };
};
