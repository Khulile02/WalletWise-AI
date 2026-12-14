import prisma from "../../../config/database.js";
import { analyzeStatementRows } from "./statement.service.js";

// ======================================================
// ERROR HELPER
// ======================================================

const createError = (message, statusCode = 400) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
};

// ======================================================
// NORMALIZE TEXT
// ======================================================

const normalizeText = (value) =>
  String(value ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

// ======================================================
// CATEGORY AND MERCHANT HELPERS
// ======================================================

const findCategoryById = (categories, categoryId) => {
  if (!categoryId) return null;

  return categories.find((category) => category.id === categoryId) ?? null;
};

const findMerchantByName = (merchants, merchantName) => {
  if (!merchantName) return null;

  const target = normalizeText(merchantName);

  if (!target) return null;

  return (
    merchants.find((merchant) => normalizeText(merchant.name) === target) ??
    null
  );
};

// ======================================================
// CATEGORY / DIRECTION VALIDATION
//
// OUTFLOW -> EXPENSE or BOTH
// INFLOW  -> INCOME or BOTH
// ======================================================

const isCategoryCompatibleWithDirection = (category, direction) => {
  if (!category) return true;

  if (direction === "OUTFLOW") {
    return ["EXPENSE", "BOTH"].includes(category.categoryType);
  }

  if (direction === "INFLOW") {
    return ["INCOME", "BOTH"].includes(category.categoryType);
  }

  return false;
};

const buildCategoryDirectionError = ({ row, category }) => ({
  rowNumber: row.rowNumber,
  description: row.description,
  amount: row.amount,
  direction: row.direction,
  code: "CATEGORY_DIRECTION_MISMATCH",
  message:
    row.direction === "OUTFLOW"
      ? `Category "${category.name}" cannot be used for an outflow transaction.`
      : `Category "${category.name}" cannot be used for an inflow transaction.`,
  flags: row.flags ?? [],
});

// ======================================================
// DECISION MAP
//
// One explicit decision per transaction row.
// ======================================================

const buildDecisionMap = (decisions, rowCount) => {
  const map = new Map();

  for (const decision of decisions ?? []) {
    const rowNumber = Number(decision?.rowNumber);

    if (!Number.isInteger(rowNumber) || rowNumber < 1) {
      throw createError("Approval decision contains an invalid row number.");
    }

    if (rowNumber > rowCount) {
      throw createError(
        `Approval decision references unknown row ${rowNumber}.`,
      );
    }

    if (map.has(rowNumber)) {
      throw createError(
        `More than one approval decision was supplied for row ${rowNumber}.`,
      );
    }

    map.set(rowNumber, {
      ...decision,
      rowNumber,
    });
  }

  return map;
};

// ======================================================
// STRUCTURAL FLAGS
// ======================================================

const hasFlag = (row, flag) => (row.flags ?? []).includes(flag);

const isTransferCandidate = (row) =>
  hasFlag(row, "POSSIBLE_TRANSFER") || hasFlag(row, "POSSIBLE_TRANSFER_PAIR");

const hasStructuralReviewFlag = (row) => {
  const flags = [
    "POSSIBLE_DUPLICATE",
    "POSSIBLE_TRANSFER",
    "POSSIBLE_TRANSFER_PAIR",
    "POSSIBLE_CARD_PAYMENT",
    "POSSIBLE_REFUND",
    "POSSIBLE_REVERSAL",
  ];

  return flags.some((flag) => hasFlag(row, flag));
};

// ======================================================
// UNRESOLVED REASON
// ======================================================

const determineUnresolvedReason = (row) => {
  if (isTransferCandidate(row)) {
    return {
      code: "TRANSFER_CONFIRMATION_REQUIRED",
      message:
        "Confirm whether this transaction is a transfer or explicitly import it as a normal transaction.",
      allowedActions: ["CONFIRM_TRANSFER", "IMPORT", "IGNORE"],
    };
  }

  if (hasFlag(row, "POSSIBLE_CARD_PAYMENT")) {
    return {
      code: "CARD_PAYMENT_CONFIRMATION_REQUIRED",
      message: "Confirm whether this transaction is a credit-card payment.",
      allowedActions: ["CONFIRM_CARD_PAYMENT", "IMPORT", "IGNORE"],
    };
  }

  if (hasFlag(row, "POSSIBLE_REFUND")) {
    return {
      code: "REFUND_CONFIRMATION_REQUIRED",
      message: "Confirm whether this transaction is a refund.",
      allowedActions: ["CONFIRM_REFUND", "IMPORT", "IGNORE"],
    };
  }

  if (hasFlag(row, "POSSIBLE_REVERSAL")) {
    return {
      code: "REVERSAL_CONFIRMATION_REQUIRED",
      message: "Confirm whether this transaction is a reversal.",
      allowedActions: ["CONFIRM_REVERSAL", "IMPORT", "IGNORE"],
    };
  }

  if (hasFlag(row, "POSSIBLE_DUPLICATE")) {
    return {
      code: "DUPLICATE_REVIEW_REQUIRED",
      message:
        "This transaction may be a duplicate. Import it if it genuinely occurred, otherwise ignore it.",
      allowedActions: ["IMPORT", "IGNORE"],
    };
  }

  const hasUsableCategory =
    Boolean(row.suggestedCategory?.categoryId) &&
    row.suggestedCategory?.existsInWorkspace !== false;

  if (row.direction === "OUTFLOW" && !hasUsableCategory) {
    return {
      code: "CATEGORY_REQUIRED",
      message: "Choose a category before importing this spending transaction.",
      allowedActions: ["IMPORT", "IGNORE"],
    };
  }

  return {
    code: "USER_REVIEW_REQUIRED",
    message: "This transaction requires user review.",
    allowedActions: ["IMPORT", "IGNORE"],
  };
};

// ======================================================
// BUILD CANONICAL TRANSACTION INPUT
// ======================================================

const buildImportTransaction = ({
  row,
  account,
  category,
  merchant,
  approvalSource,
}) => ({
  rowNumber: row.rowNumber,
  accountId: account.id,
  accountName: account.name,
  bookedAt: row.bookedAt,
  description: row.description,
  amount: row.amount,
  direction: row.direction,
  categoryId: category?.id ?? null,
  categoryName: category?.name ?? null,
  merchantName: merchant?.name ?? row.detectedMerchant?.name ?? null,
  reference: row.reference ?? null,
  sourceBank: row.sourceBank ?? null,
  financialTreatment: row.direction === "INFLOW" ? "INCOME" : "SPENDING",
  approvalSource,
  duplicateOverride:
    approvalSource === "USER" && hasFlag(row, "POSSIBLE_DUPLICATE"),
  originalFlags: [...(row.flags ?? [])],
});

// ======================================================
// BUILD CONFIRMED STRUCTURAL TRANSACTION
// ======================================================

const buildConfirmedStructuralRow = ({ row, account, financialTreatment }) => ({
  rowNumber: row.rowNumber,
  accountId: account.id,
  accountName: account.name,
  bookedAt: row.bookedAt,
  description: row.description,
  amount: row.amount,
  direction: row.direction,
  reference: row.reference ?? null,
  sourceBank: row.sourceBank ?? null,
  financialTreatment,
  originalFlags: [...(row.flags ?? [])],
});

// ======================================================
// APPROVAL CATEGORY SUMMARY
// ======================================================

const buildApprovalCategorySummary = (transactions) => {
  const totals = new Map();

  for (const transaction of transactions) {
    if (transaction.direction !== "OUTFLOW") {
      continue;
    }

    const category = transaction.categoryName ?? "Uncategorised";

    const amount = Number(transaction.amount);

    if (!totals.has(category)) {
      totals.set(category, {
        category,
        count: 0,
        total: 0,
      });
    }

    const item = totals.get(category);

    item.count += 1;
    item.total += amount;
  }

  return [...totals.values()]
    .map((item) => ({
      category: item.category,
      count: item.count,
      total: item.total.toFixed(2),
    }))
    .sort((first, second) => Number(second.total) - Number(first.total));
};

// ======================================================
// CONFIRM STRUCTURAL ACTION
//
// Refunds, transfers and card payments are kept
// separate from normal spending and income.
// ======================================================

const confirmStructuralAction = ({ row, decision, account }) => {
  if (decision.action === "CONFIRM_TRANSFER") {
    if (!isTransferCandidate(row)) {
      return {
        error: {
          code: "NOT_A_TRANSFER_CANDIDATE",
          message:
            "WalletWise did not detect this row as a transfer candidate.",
        },
      };
    }

    return {
      type: "TRANSFER",
      value: buildConfirmedStructuralRow({
        row,
        account,
        financialTreatment: "CONFIRMED_TRANSFER",
      }),
    };
  }

  if (decision.action === "CONFIRM_CARD_PAYMENT") {
    if (!hasFlag(row, "POSSIBLE_CARD_PAYMENT")) {
      return {
        error: {
          code: "NOT_A_CARD_PAYMENT_CANDIDATE",
          message:
            "WalletWise did not detect this row as a credit-card payment candidate.",
        },
      };
    }

    return {
      type: "CARD_PAYMENT",
      value: buildConfirmedStructuralRow({
        row,
        account,
        financialTreatment: "CONFIRMED_CARD_PAYMENT",
      }),
    };
  }

  if (decision.action === "CONFIRM_REFUND") {
    if (!hasFlag(row, "POSSIBLE_REFUND")) {
      return {
        error: {
          code: "NOT_A_REFUND_CANDIDATE",
          message: "WalletWise did not detect this row as a refund candidate.",
        },
      };
    }

    return {
      type: "REFUND",
      value: buildConfirmedStructuralRow({
        row,
        account,
        financialTreatment: "CONFIRMED_REFUND",
      }),
    };
  }

  if (decision.action === "CONFIRM_REVERSAL") {
    if (!hasFlag(row, "POSSIBLE_REVERSAL")) {
      return {
        error: {
          code: "NOT_A_REVERSAL_CANDIDATE",
          message:
            "WalletWise did not detect this row as a reversal candidate.",
        },
      };
    }

    return {
      type: "REVERSAL",
      value: buildConfirmedStructuralRow({
        row,
        account,
        financialTreatment: "CONFIRMED_REVERSAL",
      }),
    };
  }

  return null;
};

// ======================================================
// BUILD STATEMENT APPROVAL
//
// Pure function: no database writes.
//
// Explicit decisions are independently validated.
// Only safe deterministic transactions pass
// without a user decision.
// ======================================================

export const buildStatementApproval = ({
  analysis,
  decisions,
  categories,
  merchants,
  account,
}) => {
  const decisionMap = buildDecisionMap(
    decisions ?? [],
    analysis.transactions.length,
  );

  const importReadyTransactions = [];
  const confirmedTransfers = [];
  const confirmedCardPayments = [];
  const confirmedRefunds = [];
  const confirmedReversals = [];
  const ignoredRows = [];
  const unresolvedRows = [];

  let automaticallyApproved = 0;
  let userApproved = 0;

  for (const row of analysis.transactions) {
    const decision = decisionMap.get(row.rowNumber);

    // ==================================================
    // EXPLICIT IGNORE
    // ==================================================

    if (decision?.action === "IGNORE") {
      ignoredRows.push({
        rowNumber: row.rowNumber,
        description: row.description,
        amount: row.amount,
        direction: row.direction,
        reason: decision.note ?? "Ignored by user.",
      });

      continue;
    }

    // ==================================================
    // EXPLICIT STRUCTURAL CONFIRMATION
    // ==================================================

    if (
      decision &&
      [
        "CONFIRM_TRANSFER",
        "CONFIRM_CARD_PAYMENT",
        "CONFIRM_REFUND",
        "CONFIRM_REVERSAL",
      ].includes(decision.action)
    ) {
      const confirmed = confirmStructuralAction({
        row,
        decision,
        account,
      });

      if (confirmed?.error) {
        unresolvedRows.push({
          rowNumber: row.rowNumber,
          description: row.description,
          amount: row.amount,
          direction: row.direction,
          ...confirmed.error,
          flags: row.flags ?? [],
        });

        continue;
      }

      if (confirmed.type === "TRANSFER") {
        confirmedTransfers.push(confirmed.value);
      }

      if (confirmed.type === "CARD_PAYMENT") {
        confirmedCardPayments.push(confirmed.value);
      }

      if (confirmed.type === "REFUND") {
        confirmedRefunds.push(confirmed.value);
      }

      if (confirmed.type === "REVERSAL") {
        confirmedReversals.push(confirmed.value);
      }

      continue;
    }

    // ==================================================
    // EXPLICIT IMPORT
    //
    // Manual approvals and accepted Suggestions
    // must provide a valid Category where required.
    // ==================================================

    if (decision?.action === "IMPORT") {
      let category = null;
      let merchant = null;

      // =================================================
      // RESOLVE EXPLICIT CATEGORY
      // =================================================

      if (decision.categoryId) {
        category = findCategoryById(categories, decision.categoryId);

        if (!category) {
          unresolvedRows.push({
            rowNumber: row.rowNumber,
            description: row.description,
            amount: row.amount,
            direction: row.direction,
            code: "INVALID_CATEGORY",
            message:
              "The selected category is not an active category in this workspace.",
            flags: row.flags ?? [],
          });

          continue;
        }
      } else if (row.suggestedCategory?.categoryId) {
        category = findCategoryById(
          categories,
          row.suggestedCategory.categoryId,
        );
      }

      // =================================================
      // OUTFLOW CATEGORY REQUIREMENT
      // =================================================

      if (row.direction === "OUTFLOW" && !category) {
        unresolvedRows.push({
          rowNumber: row.rowNumber,
          description: row.description,
          amount: row.amount,
          direction: row.direction,
          code: "CATEGORY_REQUIRED",
          message:
            "A category is required before this spending transaction can be imported.",
          flags: row.flags ?? [],
        });

        continue;
      }

      if (
        category &&
        !isCategoryCompatibleWithDirection(category, row.direction)
      ) {
        unresolvedRows.push(
          buildCategoryDirectionError({
            row,
            category,
          }),
        );

        continue;
      }

      // =================================================
      // RESOLVE EXPLICIT MERCHANT
      // =================================================

      if (decision.merchantName) {
        merchant = findMerchantByName(merchants, decision.merchantName);

        if (!merchant) {
          unresolvedRows.push({
            rowNumber: row.rowNumber,
            description: row.description,
            amount: row.amount,
            direction: row.direction,
            code: "INVALID_MERCHANT",
            message:
              "The selected merchant is not an active merchant in this workspace.",
            flags: row.flags ?? [],
          });

          continue;
        }
      }

      importReadyTransactions.push(
        buildImportTransaction({
          row,
          account,
          category,
          merchant,
          approvalSource: "USER",
        }),
      );

      userApproved += 1;
      continue;
    }

    // ==================================================
    // AUTOMATIC DETERMINISTIC APPROVAL
    //
    // No explicit user decision.
    // No structural review flags.
    // Category must be valid for direction.
    // ==================================================

    if (!row.reviewRequired && !hasStructuralReviewFlag(row)) {
      const category = row.suggestedCategory?.categoryId
        ? findCategoryById(categories, row.suggestedCategory.categoryId)
        : null;

      if (row.direction === "OUTFLOW" && !category) {
        const reason = determineUnresolvedReason(row);

        unresolvedRows.push({
          rowNumber: row.rowNumber,
          description: row.description,
          amount: row.amount,
          direction: row.direction,
          ...reason,
          flags: row.flags ?? [],
        });

        continue;
      }

      if (
        category &&
        !isCategoryCompatibleWithDirection(category, row.direction)
      ) {
        unresolvedRows.push(
          buildCategoryDirectionError({
            row,
            category,
          }),
        );

        continue;
      }

      const merchant = row.detectedMerchant?.merchantId
        ? (merchants.find(
            (candidate) => candidate.id === row.detectedMerchant.merchantId,
          ) ?? null)
        : null;

      importReadyTransactions.push(
        buildImportTransaction({
          row,
          account,
          category,
          merchant,
          approvalSource: "RULE",
        }),
      );

      automaticallyApproved += 1;
      continue;
    }

    // ==================================================
    // REMAINS UNRESOLVED
    // ==================================================

    const reason = determineUnresolvedReason(row);

    unresolvedRows.push({
      rowNumber: row.rowNumber,
      description: row.description,
      amount: row.amount,
      direction: row.direction,
      ...reason,
      flags: row.flags ?? [],
    });
  }

  // ====================================================
  // RESULT
  // ====================================================

  return {
    readyForImport: unresolvedRows.length === 0,

    summary: {
      totalRows: analysis.transactions.length,

      automaticallyApproved,
      userApproved,

      importReadyCount: importReadyTransactions.length,

      confirmedTransferCount: confirmedTransfers.length,

      confirmedCardPaymentCount: confirmedCardPayments.length,

      confirmedRefundCount: confirmedRefunds.length,

      confirmedReversalCount: confirmedReversals.length,

      ignoredCount: ignoredRows.length,

      unresolvedCount: unresolvedRows.length,
    },

    categorySummary: buildApprovalCategorySummary(importReadyTransactions),

    importReadyTransactions,
    confirmedTransfers,
    confirmedCardPayments,
    confirmedRefunds,
    confirmedReversals,
    ignoredRows,
    unresolvedRows,
  };
};

// ======================================================
// APPROVE STATEMENT
//
// FINAL TRUST BOUNDARY BEFORE COMMIT.
//
// Re-runs deterministic intelligence independently
// from the saved review data.
//
// NEW:
// Load merchant defaultCategoryId so this approval
// pass uses the same merchant-category fallback as
// statement.service.js.
//
// No canonical transactions are created here.
// ======================================================

const approveStatement = async (workspaceId, data) => {
  const [account, categories, merchants] = await Promise.all([
    prisma.account.findFirst({
      where: {
        id: data.accountId,
        workspaceId,
        isActive: true,
      },

      select: {
        id: true,
        name: true,
      },
    }),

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

        // Required by the merchant default
        // category fallback in statement.service.js.
        defaultCategoryId: true,
      },
    }),
  ]);

  if (!account) {
    throw createError("Account not found or inactive in this workspace.", 404);
  }

  // ====================================================
  // INDEPENDENT DETERMINISTIC ANALYSIS
  //
  // AI and Suggestions remain advisory.
  // ====================================================

  const analysis = analyzeStatementRows({
    transactions: data.transactions,
    categories,
    merchants,
    sourceBank: data.sourceBank ?? null,
  });

  // ====================================================
  // VALIDATE DECISIONS AND BUILD APPROVAL RESULT
  // ====================================================

  const approval = buildStatementApproval({
    analysis,
    decisions: data.decisions ?? [],
    categories,
    merchants,
    account,
  });

  return {
    sourceBank: data.sourceBank ?? null,

    account: {
      id: account.id,
      name: account.name,
    },

    ...approval,

    persisted: false,
    imported: false,

    approvalVersion: "STATEMENT_APPROVAL_V3",
  };
};

// ======================================================
// EXPORT
// ======================================================

const statementApprovalService = {
  approveStatement,
  buildStatementApproval,
};

export default statementApprovalService;
