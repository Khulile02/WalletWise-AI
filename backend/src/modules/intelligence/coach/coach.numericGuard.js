// WALLETWISE COACH NUMERIC FACT GUARD

//
// WalletWise calculates financial values.
// Groq explains them.
//
// The guard allows:
// - verified WalletWise money values
// - verified WalletWise percentages
// - normal display rounding
// - scenario result values
// - scenario difference magnitudes
//
// The guard blocks:
// - invented financial amounts
// - invented percentages
// - calculations not supplied by WalletWise
//
// Example:
//
// WalletWise:
//
// Debt payment before = R5,000
// Debt payment after  = R7,000
// Difference          = R2,000
//
// Allowed:
// R5,000
// R7,000
// R2,000
//
// Not allowed:
//
// R6,000
//
// unless WalletWise explicitly supplied R6,000.

// PATH HELPERS

const normalizeKey = (key) => {
  return String(key ?? "")
    .replace(/[_\-\s]/g, "")
    .toLowerCase();
};

const normalizePath = (path) => {
  return path.map(normalizeKey);
};

const getLeafKey = (path) => {
  if (!path || path.length === 0) {
    return "";
  }

  return normalizeKey(path[path.length - 1]);
};

const pathContains = (path, key) => {
  const normalized = normalizeKey(key);

  return normalizePath(path).includes(normalized);
};

// NON-FINANCIAL FIELDS

const NON_FINANCIAL_KEYS = new Set([
  "year",
  "month",
  "day",

  "duedate",
  "dueday",
  "targetdate",
  "startdate",
  "enddate",
  "asof",

  "count",
  "billcount",
  "transactioncount",
  "activegoalcount",
  "activedebtcount",
  "accountsmissingbalance",

  "monthsremaining",
  "daysremaining",

  "index",
]);

// MONEY KEYWORDS

const MONEY_KEYWORDS = [
  "amount",

  "balance",

  "income",

  "spending",

  "spent",

  "budget",

  "payment",

  "contribution",

  "commitment",

  "buffer",

  "shortfall",

  "overspend",

  "remaining",

  "expected",

  "repayment",

  "principal",

  "salary",

  "expense",

  "cost",

  "cash",

  "value",

  // IMPORTANT FOR SCENARIOS
  "totalplanned",
];

// PERCENTAGE KEYWORDS

const PERCENTAGE_KEYWORDS = [
  "percentage",
  "percent",

  "rate",

  "usage",

  "progress",

  "utilization",
];

// KNOWN PERCENTAGE FIELDS

const PERCENTAGE_FIELDS = new Set([
  "interestrate",

  "percentageused",

  "progresspercentage",

  "payoffprogresspercentage",

  "budgetusagepercentage",

  "changepercentage",

  "generalspendingpercentage",

  "fuelpercentage",

  "utilitiespercentage",

  "debtinterestpercentage",

  "exchangeratepercentage",

  "spendingrate",

  "retentionrate",

  "commitmentrate",

  "savingsrate",

  "repaymentrate",

  "budgetrate",

  "bufferrate",

  "externaladjustment",
]);

// NORMALIZE NUMBER
//
// Examples:
//
// R5,000.00       -> 5000
// R5 000          -> 5000
// ZAR 5000        -> 5000
// 5000 rand       -> 5000
// 75.72%          -> 75.72
//
// Also:
//
// R5k             -> 5000
// R1.5k           -> 1500
// R1m             -> 1000000

const normalizeNumber = (value) => {
  if (value === null || value === undefined) {
    return null;
  }

  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }

  if (typeof value !== "string") {
    return null;
  }

  let cleaned = value.trim().toLowerCase();

  cleaned = cleaned
    .replace(/\bzar\b/g, "")
    .replace(/\brand\b/g, "")
    .replace(/%/g, "")
    .replace(/\bpercentage\b/g, "")
    .replace(/\bpercent\b/g, "")
    .replace(/^r(?=\s*-?\d)/i, "")
    .trim();

  let multiplier = 1;

  if (/k$/i.test(cleaned)) {
    multiplier = 1000;

    cleaned = cleaned.slice(0, -1);
  } else if (/m$/i.test(cleaned)) {
    multiplier = 1000000;

    cleaned = cleaned.slice(0, -1);
  }

  cleaned = cleaned.replace(/,/g, "").replace(/\s+/g, "");

  if (!cleaned) {
    return null;
  }

  if (!/^-?\d+(?:\.\d+)?$/.test(cleaned)) {
    return null;
  }

  const parsed = Number(cleaned);

  if (!Number.isFinite(parsed)) {
    return null;
  }

  return parsed * multiplier;
};

// DISPLAY DECIMAL COUNT

const getDisplayedDecimals = (raw) => {
  const match = String(raw ?? "").match(/\.(\d+)/);

  if (!match) {
    return 0;
  }

  return match[1].length;
};

// NON-FINANCIAL CHECK

const isNonFinancialField = (path) => {
  const leaf = getLeafKey(path);

  return NON_FINANCIAL_KEYS.has(leaf);
};

// PERCENTAGE CHECK

const isPercentageField = (path) => {
  const normalizedPath = normalizePath(path);

  const leaf = getLeafKey(path);

  if (!leaf) {
    return false;
  }

  // ====================================================
  // Financial Plan percentage container
  //
  // percentages: {
  //   budget: 20.31,
  //   bills: 0.62,
  //   goals: 11.90,
  //   debt: 15.63,
  //   total: 48.46,
  //   buffer: 51.54
  // }
  // ====================================================

  if (normalizedPath.includes("percentages")) {
    return true;
  }

  if (normalizedPath.includes("percentage")) {
    return true;
  }

  if (PERCENTAGE_FIELDS.has(leaf)) {
    return true;
  }

  return PERCENTAGE_KEYWORDS.some((keyword) => leaf.includes(keyword));
};

// SCENARIO PATH CHECKS

const isScenarioPath = (path) => {
  return pathContains(path, "scenario");
};

const isScenarioDifferencePath = (path) => {
  return isScenarioPath(path) && pathContains(path, "difference");
};

const isScenarioFinancialSnapshotPath = (path) => {
  if (!isScenarioPath(path)) {
    return false;
  }

  return (
    pathContains(path, "baseline") ||
    pathContains(path, "result") ||
    pathContains(path, "difference")
  );
};

// MONEY FIELD CHECK

const isMoneyField = (path) => {
  const leaf = getLeafKey(path);

  if (!leaf) {
    return false;
  }

  if (isNonFinancialField(path)) {
    return false;
  }

  if (isPercentageField(path)) {
    return false;
  }

  // ====================================================
  // SCENARIO SNAPSHOTS
  //
  // baseline/result/difference are generated by our
  // deterministic Scenario Service.
  //
  // Numeric values inside these snapshots are trusted
  // financial results unless explicitly identified as
  // non-financial or percentage fields.
  // ====================================================

  if (isScenarioFinancialSnapshotPath(path)) {
    return true;
  }

  // ====================================================
  // INTEREST
  //
  // estimatedMonthlyInterest = MONEY
  // interestRate             = PERCENTAGE
  // ====================================================

  if (leaf.includes("interest") && !leaf.includes("rate")) {
    return true;
  }

  return MONEY_KEYWORDS.some((keyword) => leaf.includes(keyword));
};

// ADD VERIFIED VALUE

const pushVerifiedValue = (collection, { value, path, type }) => {
  const normalized = normalizeNumber(value);

  if (normalized === null) {
    return;
  }

  collection.push({
    value: normalized,

    path: path.join("."),

    type,
  });

  // ====================================================
  // SCENARIO DIFFERENCE MAGNITUDE
  //
  // Scenario Service may return:
  //
  // remainingBuffer: -2000
  //
  // Groq will naturally explain this as:
  //
  // "Your buffer decreases by R2,000."
  //
  // R2,000 is the correct magnitude of the trusted
  // -R2,000 difference.
  //
  // Therefore we explicitly whitelist the ABSOLUTE
  // magnitude for scenario difference values.
  // ====================================================

  if (type === "MONEY" && isScenarioDifferencePath(path) && normalized !== 0) {
    collection.push({
      value: Math.abs(normalized),

      path: `${path.join(".")}.__absoluteMagnitude`,

      type: "MONEY",
    });
  }
};

// EXTRACT MONEY FROM TEXT

const extractMoneyClaims = (text) => {
  const source = String(text ?? "");

  const claims = [];

  // Supports spaces including narrow/no-break spaces.
  const prefixRegex =
    /\b(?:ZAR|R)\s*-?\d+(?:[\s,]\d{3})*(?:\.\d+)?\s*[kKmM]?\b/g;

  const suffixRegex = /\b-?\d+(?:[\s,]\d{3})*(?:\.\d+)?\s*[kKmM]?\s+rand\b/gi;

  const matches = [
    ...(source.match(prefixRegex) ?? []),

    ...(source.match(suffixRegex) ?? []),
  ];

  for (const raw of matches) {
    const value = normalizeNumber(raw);

    if (value === null) {
      continue;
    }

    claims.push({
      type: "MONEY",

      raw: raw.trim(),

      value,

      decimals: getDisplayedDecimals(raw),
    });
  }

  return claims;
};

// EXTRACT PERCENTAGES FROM TEXT

const extractPercentageClaims = (text) => {
  const source = String(text ?? "");

  const claims = [];

  const regex = /\b-?\d+(?:\.\d+)?\s*(?:%|percent(?:age)?)\b/gi;

  const matches = source.match(regex) ?? [];

  for (const raw of matches) {
    const value = normalizeNumber(raw);

    if (value === null) {
      continue;
    }

    claims.push({
      type: "PERCENTAGE",

      raw: raw.trim(),

      value,

      decimals: getDisplayedDecimals(raw),
    });
  }

  return claims;
};

// TRUST WALLETWISE-GENERATED TEXT
//
// Insight Service may produce:
//
// "Fuel has used 89.6% of its R2,500 budget."
//
// Those explicitly formatted financial values are already
// generated by trusted WalletWise services.

const collectFinancialValuesFromTrustedText = (text, result, path) => {
  const moneyClaims = extractMoneyClaims(text);

  for (const claim of moneyClaims) {
    result.money.push({
      value: claim.value,

      path: path.join("."),

      type: "MONEY",
    });
  }

  const percentageClaims = extractPercentageClaims(text);

  for (const claim of percentageClaims) {
    result.percentages.push({
      value: claim.value,

      path: path.join("."),

      type: "PERCENTAGE",
    });
  }
};

// COLLECT VERIFIED FINANCIAL VALUES

const collectVerifiedFinancialValues = (
  value,
  path = [],
  result = {
    money: [],
    percentages: [],
  },
) => {
  if (value === null || value === undefined) {
    return result;
  }

  // ====================================================
  // ARRAY
  // ====================================================

  if (Array.isArray(value)) {
    value.forEach((item, index) => {
      collectVerifiedFinancialValues(item, [...path, String(index)], result);
    });

    return result;
  }

  // ====================================================
  // OBJECT
  // ====================================================

  if (typeof value === "object" && !(value instanceof Date)) {
    for (const [key, nestedValue] of Object.entries(value)) {
      collectVerifiedFinancialValues(nestedValue, [...path, key], result);
    }

    return result;
  }

  // ====================================================
  // TRUSTED TEXT
  // ====================================================

  if (typeof value === "string") {
    collectFinancialValuesFromTrustedText(value, result, path);
  }

  if (isNonFinancialField(path)) {
    return result;
  }

  // ====================================================
  // PERCENTAGE
  // ====================================================

  if (isPercentageField(path)) {
    pushVerifiedValue(result.percentages, {
      value,
      path,
      type: "PERCENTAGE",
    });

    return result;
  }

  // ====================================================
  // MONEY
  // ====================================================

  if (isMoneyField(path)) {
    pushVerifiedValue(result.money, {
      value,
      path,
      type: "MONEY",
    });
  }

  return result;
};

// FLOAT COMPARISON

const almostEqual = (a, b, tolerance = 0.000001) => {
  return Math.abs(Number(a) - Number(b)) <= tolerance;
};

// NORMAL DISPLAY ROUNDING
//
// WalletWise:
//
// 75.72%
//
// Allowed:
//
// 75.72%
// 75.7%
// 76%
//
// WalletWise:
//
// R12,500.50
//
// Allowed:
//
// R12,500.50
// R12,500.5
// R12,501
//
// We do NOT allow arbitrary approximations such as:
//
// R5,106.50 -> R5,100
//
// because that is approximation rather than ordinary
// decimal-place rounding.

const matchesWithDisplayRounding = (claim, verifiedValue) => {
  const verified = Number(verifiedValue);

  const claimed = Number(claim.value);

  if (almostEqual(claimed, verified)) {
    return true;
  }

  const decimals = Math.min(Math.max(claim.decimals ?? 0, 0), 6);

  const roundedVerified = Number(verified.toFixed(decimals));

  return almostEqual(claimed, roundedVerified);
};

// ALLOWED MONEY CLAIM

const isAllowedMoneyClaim = (claim, verifiedMoney) => {
  return verifiedMoney.some((verified) =>
    matchesWithDisplayRounding(claim, verified.value),
  );
};

// ALLOWED PERCENTAGE CLAIM

const isAllowedPercentageClaim = (claim, verifiedPercentages) => {
  return verifiedPercentages.some((verified) =>
    matchesWithDisplayRounding(claim, verified.value),
  );
};

// REMOVE DUPLICATES

const removeDuplicateClaims = (claims) => {
  const unique = [];

  const seen = new Set();

  for (const claim of claims) {
    const key = [claim.type, claim.value, claim.decimals].join(":");

    if (seen.has(key)) {
      continue;
    }

    seen.add(key);

    unique.push(claim);
  }

  return unique;
};

// GET UNSUPPORTED CLAIMS

export const getUnsupportedFinancialClaims = (answer, context) => {
  const verified = collectVerifiedFinancialValues(context);

  const moneyClaims = extractMoneyClaims(answer);

  const percentageClaims = extractPercentageClaims(answer);

  const unsupportedMoney = moneyClaims.filter(
    (claim) => !isAllowedMoneyClaim(claim, verified.money),
  );

  const unsupportedPercentages = percentageClaims.filter(
    (claim) => !isAllowedPercentageClaim(claim, verified.percentages),
  );

  return removeDuplicateClaims([
    ...unsupportedMoney,
    ...unsupportedPercentages,
  ]);
};

// VALIDATE

export const validateFinancialClaims = (answer, context) => {
  const unsupported = getUnsupportedFinancialClaims(answer, context);

  return {
    valid: unsupported.length === 0,

    unsupported,
  };
};

// DEBUG HELPER
//
// Useful during development.
//
// Do not expose this directly to the frontend.

export const getVerifiedFinancialValues = (context) => {
  return collectVerifiedFinancialValues(context);
};

// EXPORT

const numericGuard = {
  validateFinancialClaims,
  getUnsupportedFinancialClaims,
  getVerifiedFinancialValues,
};

export default numericGuard;
