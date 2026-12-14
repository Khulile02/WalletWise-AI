import prisma from "../../../config/database.js";
import statementAIService from "./statement.ai.js";

import {
  STATEMENT_RULES,
  TRANSFER_PATTERNS,
  CARD_PAYMENT_PATTERNS,
  REFUND_PATTERNS,
  REVERSAL_PATTERNS,
} from "./statement.rules.js";

// ======================================================
// CONSTANTS
// ======================================================

const AI_SUGGESTION_THRESHOLD = 0.8;

// ======================================================
// TEXT HELPERS
// ======================================================

const normalizeText = (value) => {
  return String(value ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
};

// ======================================================
// MONEY HELPERS
// ======================================================

const toCents = (value) => {
  const text = String(value).trim().replace(/,/g, "");

  const negative = text.startsWith("-");
  const unsigned = negative ? text.slice(1) : text;

  const [whole = "0", fraction = ""] = unsigned.split(".");

  const cents =
    Number(whole) * 100 + Number(fraction.padEnd(2, "0").slice(0, 2));

  return negative ? -cents : cents;
};

const fromCents = (cents) => {
  return (cents / 100).toFixed(2);
};

// ======================================================
// DATE HELPERS
// ======================================================

const toDateOnly = (value) => {
  return new Date(value).toISOString().slice(0, 10);
};

const dayDifference = (first, second) => {
  const firstDate = new Date(toDateOnly(first));
  const secondDate = new Date(toDateOnly(second));

  return Math.abs(
    Math.round((secondDate.getTime() - firstDate.getTime()) / 86400000),
  );
};

// ======================================================
// PATTERN MATCHING
// ======================================================

const matchesAnyPattern = (description, patterns) => {
  return patterns.some((pattern) => pattern.test(description));
};

// ======================================================
// CATEGORY MATCHING
// ======================================================

const findCategory = (categories, name) => {
  if (!name) {
    return null;
  }

  const target = normalizeText(name);

  return (
    categories.find((category) => normalizeText(category.name) === target) ??
    null
  );
};

// ======================================================
// DETERMINISTIC RULE MATCHING
// ======================================================

const matchStatementRule = (transaction) => {
  return (
    STATEMENT_RULES.find((rule) => {
      if (rule.directions && !rule.directions.includes(transaction.direction)) {
        return false;
      }

      return matchesAnyPattern(transaction.description, rule.patterns);
    }) ?? null
  );
};

// ======================================================
// EXISTING MERCHANT MATCHING
//
// Longer merchant names are matched first.
//
// Example:
// Uber Eats should match before Uber.
// ======================================================

const matchExistingMerchant = (description, merchants) => {
  const normalizedDescription = normalizeText(description);

  const candidates = merchants
    .map((merchant) => ({
      ...merchant,
      normalizedName: normalizeText(merchant.name),
    }))
    .filter((merchant) => merchant.normalizedName.length >= 4)
    .sort(
      (first, second) =>
        second.normalizedName.length - first.normalizedName.length,
    );

  return (
    candidates.find((merchant) =>
      normalizedDescription.includes(merchant.normalizedName),
    ) ?? null
  );
};

// ======================================================
// ANALYSE INDIVIDUAL TRANSACTION
// ======================================================

const analyseTransaction = ({
  transaction,
  rowNumber,
  categories,
  merchants,
}) => {
  const normalizedDescription = normalizeText(transaction.description);

  const rule = matchStatementRule(transaction);

  const existingMerchant = matchExistingMerchant(
    transaction.description,
    merchants,
  );

  // ====================================================
  // MERCHANT DETECTION
  // ====================================================

  let detectedMerchant = null;

  if (existingMerchant) {
    detectedMerchant = {
      merchantId: existingMerchant.id,
      name: existingMerchant.name,
      confidence: 0.99,
      source: "KNOWN_MERCHANT",
    };
  } else if (rule?.merchantName) {
    detectedMerchant = {
      merchantId: null,
      name: rule.merchantName,
      confidence: rule.confidence,
      source: "RULE",
    };
  }

  // ====================================================
  // RULE-BASED CATEGORY DETECTION
  //
  // Rules take priority over merchant defaults.
  //
  // Missing rule categories remain provisional.
  // ====================================================

  let suggestedCategory = null;

  if (rule?.categoryName) {
    const category = findCategory(categories, rule.categoryName);

    suggestedCategory = {
      categoryId: category?.id ?? null,
      name: category?.name ?? rule.categoryName,
      confidence: rule.confidence,
      source: "RULE",
      existsInWorkspace: Boolean(category),
    };
  }

  // ====================================================
  // NEW: MERCHANT DEFAULT CATEGORY FALLBACK
  //
  // Examples:
  //
  // Food Lovers Market -> Groceries
  // Gautrain           -> Transport
  // Makro              -> Shopping
  // Game Store         -> Shopping
  // Mr Price           -> Shopping
  // Vodacom            -> Utilities
  //
  // Important:
  //
  // - Only applies to OUTFLOW transactions.
  // - Only uses active workspace categories.
  // - Only EXPENSE or BOTH categories are permitted.
  // - A valid rule-based category is preserved.
  // - Refunds do not inherit expense categories.
  // ====================================================

  if (
    transaction.direction === "OUTFLOW" &&
    !suggestedCategory?.categoryId &&
    existingMerchant?.defaultCategoryId
  ) {
    const defaultCategory = categories.find(
      (category) =>
        category.id === existingMerchant.defaultCategoryId &&
        ["EXPENSE", "BOTH"].includes(category.categoryType),
    );

    if (defaultCategory) {
      suggestedCategory = {
        categoryId: defaultCategory.id,
        name: defaultCategory.name,
        confidence: 0.99,
        source: "MERCHANT_DEFAULT",
        existsInWorkspace: true,
      };
    }
  }

  // ====================================================
  // STRUCTURAL FLAGS
  //
  // These must remain independent of categorisation.
  // ====================================================

  const flags = [];

  if (matchesAnyPattern(transaction.description, TRANSFER_PATTERNS)) {
    flags.push("POSSIBLE_TRANSFER");
  }

  if (matchesAnyPattern(transaction.description, CARD_PAYMENT_PATTERNS)) {
    flags.push("POSSIBLE_CARD_PAYMENT");
  }

  if (matchesAnyPattern(transaction.description, REFUND_PATTERNS)) {
    flags.push("POSSIBLE_REFUND");
  }

  if (matchesAnyPattern(transaction.description, REVERSAL_PATTERNS)) {
    flags.push("POSSIBLE_REVERSAL");
  }

  const confidence =
    suggestedCategory?.confidence ?? detectedMerchant?.confidence ?? 0;

  return {
    rowNumber,

    bookedAt: new Date(transaction.bookedAt).toISOString(),

    description: transaction.description,

    normalizedDescription,

    reference: transaction.reference ?? null,

    sourceBank: transaction.sourceBank ?? null,

    amount: Number(transaction.amount).toFixed(2),

    direction: transaction.direction,

    balance:
      transaction.balance !== undefined && transaction.balance !== null
        ? Number(transaction.balance).toFixed(2)
        : null,

    detectedMerchant,
    suggestedCategory,

    aiSuggestion: null,

    flags,
    confidence,

    financialTreatment: null,
    reviewRequired: false,
  };
};

// ======================================================
// DUPLICATE DETECTION
// ======================================================

const applyDuplicateDetection = (rows) => {
  const groups = new Map();

  for (const row of rows) {
    const key = [
      toDateOnly(row.bookedAt),
      row.direction,
      toCents(row.amount),
      row.normalizedDescription,
    ].join("|");

    if (!groups.has(key)) {
      groups.set(key, []);
    }

    groups.get(key).push(row);
  }

  for (const group of groups.values()) {
    if (group.length < 2) {
      continue;
    }

    for (const row of group) {
      if (!row.flags.includes("POSSIBLE_DUPLICATE")) {
        row.flags.push("POSSIBLE_DUPLICATE");
      }
    }
  }
};

// ======================================================
// TRANSFER PAIR DETECTION
// ======================================================

const applyTransferPairDetection = (rows) => {
  for (let firstIndex = 0; firstIndex < rows.length; firstIndex += 1) {
    const first = rows[firstIndex];

    for (
      let secondIndex = firstIndex + 1;
      secondIndex < rows.length;
      secondIndex += 1
    ) {
      const second = rows[secondIndex];

      if (first.direction === second.direction) {
        continue;
      }

      if (toCents(first.amount) !== toCents(second.amount)) {
        continue;
      }

      if (dayDifference(first.bookedAt, second.bookedAt) > 2) {
        continue;
      }

      const transferHint =
        first.flags.includes("POSSIBLE_TRANSFER") ||
        second.flags.includes("POSSIBLE_TRANSFER");

      if (!transferHint) {
        continue;
      }

      for (const row of [first, second]) {
        if (!row.flags.includes("POSSIBLE_TRANSFER_PAIR")) {
          row.flags.push("POSSIBLE_TRANSFER_PAIR");
        }
      }
    }
  }
};

// ======================================================
// FINANCIAL TREATMENT
//
// Transfers are excluded from ordinary income/spending.
// Refunds and card payments remain subject to review.
// ======================================================

const applyFinancialTreatment = (rows) => {
  for (const row of rows) {
    if (row.flags.includes("POSSIBLE_TRANSFER_PAIR")) {
      row.financialTreatment = "TRANSFER";
      continue;
    }

    if (row.flags.includes("POSSIBLE_CARD_PAYMENT")) {
      row.financialTreatment = "CARD_PAYMENT_REVIEW";
      continue;
    }

    if (row.flags.includes("POSSIBLE_REFUND")) {
      row.financialTreatment = "REFUND_REVIEW";
      continue;
    }

    if (row.flags.includes("POSSIBLE_REVERSAL")) {
      row.financialTreatment = "REVERSAL_REVIEW";
      continue;
    }

    row.financialTreatment = row.direction === "INFLOW" ? "INCOME" : "SPENDING";
  }
};

// ======================================================
// RECURRING TRANSACTION DETECTION
// ======================================================

const applyRecurringDetection = (rows) => {
  const groups = new Map();

  for (const row of rows) {
    if (row.financialTreatment !== "SPENDING") {
      continue;
    }

    const key = row.detectedMerchant?.name
      ? `MERCHANT:${normalizeText(row.detectedMerchant.name)}`
      : `DESCRIPTION:${row.normalizedDescription}`;

    if (!groups.has(key)) {
      groups.set(key, []);
    }

    groups.get(key).push(row);
  }

  for (const group of groups.values()) {
    if (group.length < 2) {
      continue;
    }

    const sorted = [...group].sort(
      (first, second) => new Date(first.bookedAt) - new Date(second.bookedAt),
    );

    for (let index = 1; index < sorted.length; index += 1) {
      const previous = sorted[index - 1];
      const current = sorted[index];

      const days = dayDifference(previous.bookedAt, current.bookedAt);

      if (days < 20 || days > 40) {
        continue;
      }

      const previousAmount = toCents(previous.amount);

      const currentAmount = toCents(current.amount);

      const difference = Math.abs(previousAmount - currentAmount);

      const tolerance = Math.max(100, Math.round(previousAmount * 0.1));

      if (difference > tolerance) {
        continue;
      }

      for (const row of [previous, current]) {
        if (!row.flags.includes("POSSIBLE_RECURRING")) {
          row.flags.push("POSSIBLE_RECURRING");
        }

        if (row.suggestedCategory?.name === "Subscriptions") {
          if (!row.flags.includes("POSSIBLE_SUBSCRIPTION")) {
            row.flags.push("POSSIBLE_SUBSCRIPTION");
          }
        }
      }
    }
  }
};

// ======================================================
// REVIEW REQUIREMENTS
//
// Categorised spending can proceed automatically only
// when no structural or AI review is required.
// ======================================================

const applyReviewRequirements = (rows) => {
  const structuralFlags = [
    "POSSIBLE_DUPLICATE",
    "POSSIBLE_TRANSFER",
    "POSSIBLE_TRANSFER_PAIR",
    "POSSIBLE_CARD_PAYMENT",
    "POSSIBLE_REFUND",
    "POSSIBLE_REVERSAL",
  ];

  for (const row of rows) {
    const flagged = structuralFlags.some((flag) => row.flags.includes(flag));

    const hasExistingCategory =
      Boolean(row.suggestedCategory?.categoryId) &&
      row.suggestedCategory?.existsInWorkspace !== false;

    const unknownSpending =
      row.financialTreatment === "SPENDING" && !hasExistingCategory;

    const lowConfidence =
      row.financialTreatment === "SPENDING" && row.confidence < 0.8;

    const aiSuggested =
      row.suggestedCategory?.source === "AI" ||
      Boolean(row.aiSuggestion?.categoryProposal);

    row.reviewRequired =
      flagged || unknownSpending || lowConfidence || aiSuggested;
  }
};

// ======================================================
// AI ELIGIBILITY
//
// Structurally sensitive transactions are not sent to AI.
// ======================================================

const getAIEligibleRows = (rows) => {
  const blockedFlags = [
    "POSSIBLE_DUPLICATE",
    "POSSIBLE_TRANSFER",
    "POSSIBLE_TRANSFER_PAIR",
    "POSSIBLE_CARD_PAYMENT",
    "POSSIBLE_REFUND",
    "POSSIBLE_REVERSAL",
  ];

  return rows.filter((row) => {
    if (row.financialTreatment !== "SPENDING") {
      return false;
    }

    if (
      row.suggestedCategory?.categoryId &&
      row.suggestedCategory?.existsInWorkspace !== false
    ) {
      return false;
    }

    if (blockedFlags.some((flag) => row.flags.includes(flag))) {
      return false;
    }

    return true;
  });
};

// ======================================================
// APPLY AI SUGGESTIONS
//
// AI results remain provisional until approved.
// ======================================================

const applyAISuggestions = ({ rows, suggestions, categories }) => {
  const rowsByNumber = new Map(rows.map((row) => [row.rowNumber, row]));

  for (const suggestion of suggestions) {
    const row = rowsByNumber.get(suggestion.rowNumber);

    if (!row) {
      continue;
    }

    // ==================================================
    // PRESERVE COMPLETE AI EVIDENCE
    // ==================================================

    row.aiSuggestion = {
      merchantName: suggestion.merchantName ?? null,

      categoryId: suggestion.categoryId ?? null,

      categoryName: suggestion.categoryName ?? null,

      categoryValid: Boolean(suggestion.categoryValid),

      proposedCategoryName: suggestion.proposedCategoryName ?? null,

      proposedCategoryType: suggestion.proposedCategoryType ?? null,

      categoryProposal: suggestion.categoryProposal ?? null,

      confidence: suggestion.confidence,

      reason: suggestion.reason,
    };

    if (!row.flags.includes("AI_REVIEWED")) {
      row.flags.push("AI_REVIEWED");
    }

    const highConfidence = suggestion.confidence >= AI_SUGGESTION_THRESHOLD;

    // ==================================================
    // EXISTING CATEGORY
    // ==================================================

    if (highConfidence && suggestion.categoryValid) {
      const category = findCategory(categories, suggestion.categoryName);

      if (category) {
        row.suggestedCategory = {
          categoryId: category.id,
          name: category.name,
          confidence: suggestion.confidence,
          source: "AI",
          existsInWorkspace: true,
        };
      }
    }

    // ==================================================
    // NEW CATEGORY PROPOSAL
    // ==================================================

    if (highConfidence && suggestion.categoryProposal) {
      if (!row.flags.includes("AI_CATEGORY_PROPOSAL")) {
        row.flags.push("AI_CATEGORY_PROPOSAL");
      }
    }

    // ==================================================
    // AI MERCHANT DETECTION
    // ==================================================

    if (highConfidence && suggestion.merchantName && !row.detectedMerchant) {
      row.detectedMerchant = {
        merchantId: null,
        name: suggestion.merchantName,
        confidence: suggestion.confidence,
        source: "AI",
      };
    }

    // ==================================================
    // AI CONFIDENCE AND REVIEW FLAGS
    // ==================================================

    const hasUsefulAISuggestion =
      highConfidence &&
      (Boolean(suggestion.categoryValid) ||
        Boolean(suggestion.categoryProposal) ||
        Boolean(suggestion.merchantName));

    if (hasUsefulAISuggestion) {
      row.confidence = Math.max(
        Number(row.confidence ?? 0),
        Number(suggestion.confidence ?? 0),
      );

      if (!row.flags.includes("AI_SUGGESTION")) {
        row.flags.push("AI_SUGGESTION");
      }
    } else if (!row.flags.includes("AI_UNRESOLVED")) {
      row.flags.push("AI_UNRESOLVED");
    }

    row.reviewRequired = true;
  }
};

// ======================================================
// CATEGORY SUMMARY
// ======================================================

const buildCategorySummary = (rows, { includeAI = false } = {}) => {
  const groups = new Map();

  for (const row of rows) {
    if (row.financialTreatment !== "SPENDING") {
      continue;
    }

    let categoryName = "Uncategorised";

    const hasExistingCategory =
      Boolean(row.suggestedCategory?.categoryId) &&
      row.suggestedCategory?.existsInWorkspace !== false;

    if (hasExistingCategory) {
      categoryName = row.suggestedCategory.name;

      if (row.suggestedCategory?.source === "AI" && !includeAI) {
        categoryName = "Uncategorised";
      }
    } else if (
      includeAI &&
      row.aiSuggestion?.categoryProposal?.name &&
      Number(row.aiSuggestion?.confidence ?? 0) >= AI_SUGGESTION_THRESHOLD
    ) {
      categoryName = row.aiSuggestion.categoryProposal.name;
    }

    if (!groups.has(categoryName)) {
      groups.set(categoryName, {
        category: categoryName,
        count: 0,
        totalCents: 0,
      });
    }

    const group = groups.get(categoryName);

    group.count += 1;
    group.totalCents += toCents(row.amount);
  }

  return [...groups.values()]
    .map((group) => ({
      category: group.category,
      count: group.count,
      total: fromCents(group.totalCents),
    }))
    .sort((first, second) => Number(second.total) - Number(first.total));
};

// ======================================================
// FINANCIAL SUMMARY
// ======================================================

const buildSummary = (rows) => {
  let rawInflowCents = 0;
  let rawOutflowCents = 0;

  let incomeCents = 0;
  let spendingCents = 0;

  let transferInCents = 0;
  let transferOutCents = 0;

  let cardPaymentCents = 0;
  let refundCents = 0;
  let reversalCents = 0;

  for (const row of rows) {
    const amount = toCents(row.amount);

    // ==================================================
    // RAW BANK MOVEMENT
    // ==================================================

    if (row.direction === "INFLOW") {
      rawInflowCents += amount;
    } else {
      rawOutflowCents += amount;
    }

    // ==================================================
    // FINANCIAL TREATMENT
    // ==================================================

    switch (row.financialTreatment) {
      case "INCOME":
        incomeCents += amount;
        break;

      case "SPENDING":
        spendingCents += amount;
        break;

      case "TRANSFER":
        if (row.direction === "INFLOW") {
          transferInCents += amount;
        } else {
          transferOutCents += amount;
        }
        break;

      case "CARD_PAYMENT_REVIEW":
        cardPaymentCents += amount;
        break;

      case "REFUND_REVIEW":
        refundCents += amount;
        break;

      case "REVERSAL_REVIEW":
        reversalCents += amount;
        break;

      default:
        break;
    }
  }

  return {
    totalRows: rows.length,

    rawInflow: fromCents(rawInflowCents),

    rawOutflow: fromCents(rawOutflowCents),

    income: fromCents(incomeCents),

    spending: fromCents(spendingCents),

    transferIn: fromCents(transferInCents),

    transferOut: fromCents(transferOutCents),

    cardPaymentsPendingReview: fromCents(cardPaymentCents),

    refundsPendingReview: fromCents(refundCents),

    reversalsPendingReview: fromCents(reversalCents),

    inflowCount: rows.filter((row) => row.direction === "INFLOW").length,

    outflowCount: rows.filter((row) => row.direction === "OUTFLOW").length,

    duplicateCandidates: rows.filter((row) =>
      row.flags.includes("POSSIBLE_DUPLICATE"),
    ).length,

    transferCandidates: rows.filter((row) =>
      row.flags.includes("POSSIBLE_TRANSFER_PAIR"),
    ).length,

    recurringCandidates: rows.filter((row) =>
      row.flags.includes("POSSIBLE_RECURRING"),
    ).length,

    subscriptionCandidates: rows.filter((row) =>
      row.flags.includes("POSSIBLE_SUBSCRIPTION"),
    ).length,

    aiSuggestedRows: rows.filter((row) => row.flags.includes("AI_SUGGESTION"))
      .length,

    aiUnresolvedRows: rows.filter((row) => row.flags.includes("AI_UNRESOLVED"))
      .length,

    rowsNeedingReview: rows.filter((row) => row.reviewRequired).length,

    automaticallyRecognised: rows.filter(
      (row) =>
        !row.reviewRequired &&
        Boolean(row.suggestedCategory?.categoryId) &&
        row.suggestedCategory?.existsInWorkspace !== false,
    ).length,
  };
};

// ======================================================
// DETERMINISTIC STATEMENT ANALYSIS
// ======================================================

export const analyzeStatementRows = ({
  transactions,
  categories = [],
  merchants = [],
  sourceBank = null,
}) => {
  const rows = transactions.map((transaction, index) =>
    analyseTransaction({
      transaction: {
        ...transaction,

        sourceBank: transaction.sourceBank ?? sourceBank,
      },

      rowNumber: index + 1,

      categories,
      merchants,
    }),
  );

  applyDuplicateDetection(rows);

  applyTransferPairDetection(rows);

  applyFinancialTreatment(rows);

  applyRecurringDetection(rows);

  applyReviewRequirements(rows);

  return {
    sourceBank: sourceBank ?? null,

    summary: buildSummary(rows),

    categorySummary: buildCategorySummary(rows),

    provisionalCategorySummary: buildCategorySummary(rows, {
      includeAI: true,
    }),

    transactions: rows,
  };
};

// ======================================================
// REVIEW STATEMENT
// ======================================================

const reviewStatement = async (workspaceId, data) => {
  try {
    // ==================================================
    // LOAD WORKSPACE CATEGORIES AND MERCHANTS
    //
    // Only active reference data participates.
    // ==================================================

    const [categories, merchants] = await Promise.all([
      prisma.category.findMany({
        where: {
          workspaceId,
          isActive: true,
        },

        select: {
          id: true,
          name: true,
          categoryType: true,
        },
      }),

      prisma.merchant.findMany({
        where: {
          workspaceId,
          isActive: true,
        },

        select: {
          id: true,
          name: true,

          // NEW: Required to use merchant
          // default categories.
          defaultCategoryId: true,
        },
      }),
    ]);

    // ==================================================
    // FIRST PASS: DETERMINISTIC ANALYSIS
    // ==================================================

    const result = analyzeStatementRows({
      transactions: data.transactions,

      categories,
      merchants,

      sourceBank: data.sourceBank ?? null,
    });

    let aiUsed = false;

    let aiResult = {
      model: null,
      eligibleRows: 0,
      suggestedRows: 0,
      usage: null,
    };

    // ==================================================
    // OPTIONAL GROQ AI ANALYSIS
    // ==================================================

    if (data.useAI !== false) {
      const eligibleRows = getAIEligibleRows(result.transactions);

      aiResult.eligibleRows = eligibleRows.length;

      if (eligibleRows.length > 0) {
        try {
          const reviewed = await statementAIService.reviewUnknownTransactions({
            rows: eligibleRows,
            categories,
          });

          applyAISuggestions({
            rows: result.transactions,
            suggestions: reviewed.suggestions,
            categories,
          });

          applyReviewRequirements(result.transactions);

          aiUsed = true;

          aiResult = {
            model: reviewed.model,

            eligibleRows: eligibleRows.length,

            suggestedRows: reviewed.suggestions.filter(
              (suggestion) =>
                suggestion.confidence >= AI_SUGGESTION_THRESHOLD &&
                (suggestion.categoryValid ||
                  suggestion.categoryProposal ||
                  suggestion.merchantName),
            ).length,

            usage: reviewed.usage,
          };
        } catch (aiError) {
          // ============================================
          // AI FAILURE IS NON-FATAL
          // ============================================

          console.error("Statement AI review failed:", aiError);

          aiResult = {
            model: null,
            eligibleRows: eligibleRows.length,
            suggestedRows: 0,
            usage: null,

            error:
              "AI review unavailable. Deterministic review completed successfully.",
          };
        }
      }
    }

    // ==================================================
    // FINAL SUMMARIES
    // ==================================================

    const summary = buildSummary(result.transactions);

    const categorySummary = buildCategorySummary(result.transactions, {
      includeAI: false,
    });

    const provisionalCategorySummary = buildCategorySummary(
      result.transactions,
      {
        includeAI: true,
      },
    );

    return {
      sourceBank: data.sourceBank ?? null,

      summary,
      categorySummary,
      provisionalCategorySummary,

      transactions: result.transactions,

      persisted: false,

      aiUsed,
      ai: aiResult,

      analysisVersion: aiUsed ? "STATEMENT_AI_V3" : "STATEMENT_RULES_V2",
    };
  } catch (error) {
    console.error("Statement review failed:", error);

    throw error;
  }
};

// ======================================================
// EXPORT
// ======================================================

const statementService = {
  reviewStatement,
  analyzeStatementRows,
};

export default statementService;
