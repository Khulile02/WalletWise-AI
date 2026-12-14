import importRepository from "./import.repository.js";
import importBatchService from "./import.batch.service.js";
import { parseCsvStatement } from "./csv.parser.js";

import statementService from "../../intelligence/statements/statement.service.js";
import statementApprovalService from "../../intelligence/statements/statement.approval.service.js";
import statementCommitService from "../../intelligence/statements/statement.commit.service.js";

import suggestionService from "../../intelligence/suggestions/suggestion.service.js";

// ======================================================
// WALLETWISE IMPORT SERVICE
//
// Financial imports remain authoritative.
// Suggestions are advisory and must never cause
// a successfully committed import to fail.
//
// New functionality:
// Refresh ongoing Suggestions after a successful commit.
// ======================================================

// ======================================================
// ERROR
// ======================================================

const createError = (message, statusCode = 400) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
};

// ======================================================
// BUILD STATEMENT TRANSACTIONS FROM IMPORT ROWS
// ======================================================

const buildStatementTransactions = (batch) =>
  batch.rows.map((row) => ({
    bookedAt: row.bookedAt,
    description: row.description,
    amount: String(row.amount),
    direction: row.direction,
    reference: row.reference ?? null,
    balance: row.balance === null ? null : String(row.balance),
    sourceBank: batch.sourceBank ?? null,
  }));

// ======================================================
// BUILD SAVED DECISIONS
// ======================================================

const buildSavedDecisions = (batch) =>
  batch.rows
    .filter((row) => row.decision !== "PENDING")
    .map((row) => ({
      rowNumber: row.rowNumber,
      action: row.decision,
      categoryId: row.decisionCategoryId ?? null,
      merchantName: row.decisionMerchantName ?? null,
      note: row.decisionNote ?? null,
    }));

// ======================================================
// EMPTY SUGGESTION RESULT
// ======================================================

const emptySuggestionResult = (importBatchId, error = null) => ({
  importBatchId,
  available: error === null,
  count: 0,
  suggestions: [],
  error,
});

// ======================================================
// CREATE IMPORT SUGGESTIONS SAFELY
//
// Suggestion failures must not prevent statement review,
// approval, decisions, or canonical imports.
// ======================================================

const createImportSuggestionsSafely = async ({ workspaceId, importBatch }) => {
  if (!importBatch?.id) {
    return emptySuggestionResult(null, "Import batch unavailable.");
  }

  try {
    const result = await suggestionService.createImportSuggestions({
      workspaceId,
      importBatch,
    });

    return {
      available: true,
      ...result,
      error: null,
    };
  } catch (error) {
    console.error("Import Suggestion generation failed:", error);

    return emptySuggestionResult(
      importBatch.id,
      "Suggestions are temporarily unavailable. Statement review completed normally.",
    );
  }
};

// ======================================================
// GET IMPORT SUGGESTIONS SAFELY
// ======================================================

const getImportSuggestionsSafely = async (workspaceId, importBatchId) => {
  try {
    const suggestions = await suggestionService.getImportSuggestions(
      workspaceId,
      importBatchId,
    );

    return {
      importBatchId,
      available: true,
      count: suggestions.length,
      suggestions,
      error: null,
    };
  } catch (error) {
    console.error("Import Suggestion lookup failed:", error);

    return emptySuggestionResult(
      importBatchId,
      "Suggestions are temporarily unavailable.",
    );
  }
};

// ======================================================
// POST-COMMIT SUGGESTION REFRESH
//
// Run once per affected financial month.
//
// This is triggered only AFTER:
//
// 1. Statement commit succeeds.
// 2. ImportBatch records the commit result.
//
// It never runs during CSV preview or row review.
// ======================================================

const MAX_AUTO_REFRESH_PERIODS = 12;
const AUTO_REFRESH_LIMIT = 20;

// These import decisions may create canonical
// transactions. The post-commit transaction links
// take precedence when available.

const CANONICAL_IMPORT_DECISIONS = new Set([
  "IMPORT",
  "CONFIRM_TRANSFER",
  "CONFIRM_CARD_PAYMENT",
  "CONFIRM_REFUND",
  "CONFIRM_REVERSAL",
]);

// ======================================================
// CURRENT SOUTH AFRICAN DATE
// ======================================================

const getSouthAfricanToday = () => {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Africa/Johannesburg",
    year: "numeric",
    month: "numeric",
    day: "numeric",
  }).formatToParts(new Date());

  return {
    year: Number(parts.find((part) => part.type === "year")?.value),

    month: Number(parts.find((part) => part.type === "month")?.value),

    day: Number(parts.find((part) => part.type === "day")?.value),
  };
};

// ======================================================
// EXTRACT FINANCIAL PERIOD FROM TRANSACTION DATE
//
// Prisma DateTime values are normally Date objects.
// Date-only statement values are stored at UTC midnight.
// ======================================================

const parseBookedAtPeriod = (bookedAt) => {
  if (bookedAt === null || bookedAt === undefined) {
    return null;
  }

  if (bookedAt instanceof Date) {
    if (Number.isNaN(bookedAt.getTime())) {
      return null;
    }

    return {
      year: bookedAt.getUTCFullYear(),
      month: bookedAt.getUTCMonth() + 1,
    };
  }

  const raw = String(bookedAt).trim();

  const calendarDate = /^(\d{4})-(\d{2})-(\d{2})(?:$|T|\s)/.exec(raw);

  if (calendarDate) {
    const year = Number(calendarDate[1]);
    const month = Number(calendarDate[2]);
    const day = Number(calendarDate[3]);

    const parsed = new Date(Date.UTC(year, month - 1, day));

    if (
      parsed.getUTCFullYear() !== year ||
      parsed.getUTCMonth() + 1 !== month ||
      parsed.getUTCDate() !== day
    ) {
      return null;
    }

    return {
      year,
      month,
    };
  }

  const parsed = new Date(raw);

  if (Number.isNaN(parsed.getTime())) {
    return null;
  }

  return {
    year: parsed.getUTCFullYear(),
    month: parsed.getUTCMonth() + 1,
  };
};

// ======================================================
// GET ROWS THAT WERE INCLUDED IN THE CANONICAL COMMIT
//
// Prefer committedTransactionId from post-commit rows.
//
// This avoids refreshing months represented only by
// ignored or uncommitted statement rows.
//
// Fallback:
// Use the saved decisions when the batch service
// returns a summary without post-commit row links.
// ======================================================

const getCommittedRowsForRefresh = (beforeCommitBatch, committedBatch) => {
  const committedRows = Array.isArray(committedBatch?.rows)
    ? committedBatch.rows
    : null;

  const hasCommittedTransactionLinks =
    committedRows &&
    committedRows.some((row) =>
      Object.prototype.hasOwnProperty.call(row, "committedTransactionId"),
    );

  if (hasCommittedTransactionLinks) {
    return committedRows.filter((row) => Boolean(row.committedTransactionId));
  }

  return (beforeCommitBatch?.rows ?? []).filter((row) =>
    CANONICAL_IMPORT_DECISIONS.has(row.decision),
  );
};

// ======================================================
// IDENTIFY AFFECTED REPORTING MONTHS
//
// Example:
//
// 2026-10-05
// 2026-10-12
// 2026-11-02
//
// Produces:
//
// October 2026
// November 2026
//
// Each month is refreshed only once.
// ======================================================

const getAffectedImportPeriods = (beforeCommitBatch, committedBatch) => {
  const committedRows = getCommittedRowsForRefresh(
    beforeCommitBatch,
    committedBatch,
  );

  const periods = new Map();
  let invalidBookedAtCount = 0;

  for (const row of committedRows) {
    const period = parseBookedAtPeriod(row.bookedAt);

    if (!period) {
      invalidBookedAtCount += 1;
      continue;
    }

    const key = `${period.year}-` + String(period.month).padStart(2, "0");

    periods.set(key, period);
  }

  return {
    matchedRows: committedRows.length,
    invalidBookedAtCount,

    periods: [...periods.values()].sort(
      (first, second) =>
        second.year * 12 + second.month - (first.year * 12 + first.month),
    ),
  };
};

// ======================================================
// REFERENCE DATE FOR REFRESH
//
// Current month:
// Use today's South African date.
//
// Other months:
// Use the final day of that financial month.
//
// This prevents using a future month-end as the
// current month's as-of date.
// ======================================================

const getReferenceDateForPeriod = (period) => {
  const today = getSouthAfricanToday();

  const isCurrentMonth =
    period.year === today.year && period.month === today.month;

  const day = isCurrentMonth
    ? today.day
    : new Date(Date.UTC(period.year, period.month, 0)).getUTCDate();

  return (
    `${period.year}-` +
    `${String(period.month).padStart(2, "0")}-` +
    String(day).padStart(2, "0")
  );
};

// ======================================================
// REFRESH SUGGESTIONS AFTER COMMIT — SAFELY
//
// Guarantees:
//
// - Never changes import commit status.
// - Never retries a financial transaction commit.
// - Never refreshes per individual row.
// - Refreshes each affected month at most once.
// - Reports partial failures without throwing.
// - Limits automatic work to 12 financial months.
//
// Disable temporarily through:
//
// SUGGESTIONS_AUTO_REFRESH_AFTER_IMPORT=false
//
// Default: enabled.
// ======================================================

const refreshSuggestionsAfterCommittedImportSafely = async ({
  workspaceId,
  importId,
  beforeCommitBatch,
  committedBatch,
}) => {
  try {
    // ==================================================
    // COMMIT MUST BE RECORDED
    // ==================================================

    if (committedBatch?.status !== "COMMITTED") {
      return {
        status: "SKIPPED",
        reason: "BATCH_NOT_COMMITTED",
        refreshedCount: 0,
      };
    }

    // ==================================================
    // OPTIONAL FEATURE FLAG
    // ==================================================

    if (process.env.SUGGESTIONS_AUTO_REFRESH_AFTER_IMPORT === "false") {
      return {
        status: "SKIPPED",
        reason: "DISABLED_BY_CONFIGURATION",
        refreshedCount: 0,
      };
    }

    // ==================================================
    // AFFECTED PERIODS
    // ==================================================

    const affected = getAffectedImportPeriods(
      beforeCommitBatch,
      committedBatch,
    );

    if (affected.periods.length === 0) {
      return {
        status: "SKIPPED",
        reason: "NO_COMMITTED_TRANSACTION_PERIODS",
        matchedRows: affected.matchedRows,
        invalidBookedAtCount: affected.invalidBookedAtCount,
        refreshedCount: 0,
      };
    }

    const selectedPeriods = affected.periods.slice(0, MAX_AUTO_REFRESH_PERIODS);

    const skippedPeriods = affected.periods.slice(MAX_AUTO_REFRESH_PERIODS);

    const refreshedPeriods = [];
    const failedPeriods = [];

    // ==================================================
    // ONE REFRESH PER MONTH
    // ==================================================

    for (const period of selectedPeriods) {
      const referenceDate = getReferenceDateForPeriod(period);

      try {
        const result = await suggestionService.refreshOngoingSuggestions(
          workspaceId,
          {
            referenceDate,
            transactionLookbackMonths: 12,
            limit: AUTO_REFRESH_LIMIT,
          },
        );

        refreshedPeriods.push({
          year: period.year,
          month: period.month,
          referenceDate,

          suggestionCount: Number(result?.count ?? 0),

          persistedCount: Number(result?.persistedCount ?? 0),
        });
      } catch (error) {
        console.error(
          `Post-commit Suggestion refresh failed for import ${importId}, ${period.year}-${period.month}:`,
          error,
        );

        failedPeriods.push({
          year: period.year,
          month: period.month,
          reason: "SUGGESTION_REFRESH_FAILED",
        });
      }
    }

    // ==================================================
    // OVERALL REFRESH STATUS
    // ==================================================

    const status =
      failedPeriods.length === 0 && skippedPeriods.length === 0
        ? "COMPLETED"
        : refreshedPeriods.length > 0
          ? "PARTIAL"
          : "FAILED";

    return {
      status,

      affectedPeriodCount: affected.periods.length,

      matchedRows: affected.matchedRows,

      invalidBookedAtCount: affected.invalidBookedAtCount,

      refreshedCount: refreshedPeriods.length,

      failedCount: failedPeriods.length,

      skippedCount: skippedPeriods.length,

      refreshedPeriods,

      failedPeriods,

      skippedPeriods,
    };
  } catch (error) {
    console.error(
      `Post-commit Suggestion refresh orchestration failed for import ${importId}:`,
      error,
    );

    return {
      status: "FAILED",
      refreshedCount: 0,
      reason: "SUGGESTION_REFRESH_FAILED",
    };
  }
};

// ======================================================
// IMPORT CSV
//
// upload
//   ↓
// parse
//   ↓
// persist ImportBatch + ImportRows
//   ↓
// Statement Intelligence
//   ↓
// persist review
//   ↓
// Import Suggestions
//   ↓
// return preview
//
// No canonical Transactions are created here.
// ======================================================

const importCsv = async ({
  workspaceId,
  accountId,
  sourceBank = null,
  useAI = true,
  file,
}) => {
  // ====================================================
  // FILE
  // ====================================================

  if (!file) {
    throw createError("CSV file is required.");
  }

  if (!file.originalname.toLowerCase().endsWith(".csv")) {
    throw createError("Only CSV files are supported.");
  }

  // ====================================================
  // ACCOUNT
  // ====================================================

  const account = await importRepository.findAccountById(
    workspaceId,
    accountId,
  );

  if (!account) {
    throw createError("Account not found.", 404);
  }

  // ====================================================
  // PARSE
  // ====================================================

  let parsed;

  try {
    parsed = parseCsvStatement(file.buffer);
  } catch (error) {
    error.statusCode = 400;
    throw error;
  }

  if (parsed.rows.length === 0 && parsed.errors.length === 0) {
    throw createError("CSV does not contain any transactions.");
  }

  // ====================================================
  // CREATE IMPORT BATCH
  // ====================================================

  const batchResult = await importBatchService.createBatch(workspaceId, {
    account,

    sourceBank: sourceBank ?? account.institution ?? null,

    file,

    transactions: parsed.rows,
    parseErrors: parsed.errors,
  });

  // ====================================================
  // EXACT SAME FILE
  //
  // Avoid repeating Statement AI.
  // Preserve existing duplicate-file behaviour.
  // ====================================================

  if (batchResult.duplicateFile) {
    const existingBatch = batchResult.batch;

    const importSuggestions = await createImportSuggestionsSafely({
      workspaceId,
      importBatch: existingBatch,
    });

    return {
      duplicateFile: true,
      imported: false,

      importId: existingBatch.id,

      status: existingBatch.status,

      fileName: existingBatch.originalFilename,

      account: {
        id: existingBatch.account.id,
        name: existingBatch.account.name,
      },

      totalRows: existingBatch.totalRows,

      validRows: existingBatch.validRows,

      failedRows: existingBatch.failedRows,

      message: "This exact statement file already exists in WalletWise.",

      batch: existingBatch,

      importSuggestions,
    };
  }

  const batch = batchResult.batch;

  // ====================================================
  // EVERY ROW FAILED PARSING
  // ====================================================

  if (parsed.rows.length === 0) {
    await importBatchService.setStatus(workspaceId, batch.id, "FAILED");

    const failedBatch = await importBatchService.getBatch(
      workspaceId,
      batch.id,
    );

    return {
      duplicateFile: false,
      imported: false,

      importId: batch.id,
      status: "FAILED",
      fileName: file.originalname,

      account: {
        id: account.id,
        name: account.name,
      },

      totalRows: parsed.errors.length,

      validRows: 0,

      failedRows: parsed.errors.length,

      errors: parsed.errors,

      batch: failedBatch,

      importSuggestions: emptySuggestionResult(batch.id),
    };
  }

  // ====================================================
  // STATEMENT INTELLIGENCE
  // ====================================================

  const review = await statementService.reviewStatement(workspaceId, {
    sourceBank: batch.sourceBank,

    useAI,

    transactions: parsed.rows.map((row) => ({
      bookedAt: row.bookedAt,
      description: row.description,
      amount: row.amount,
      direction: row.direction,

      reference: row.reference ?? null,

      balance: row.balance ?? null,

      sourceBank: batch.sourceBank,
    })),
  });

  // ====================================================
  // SAVE REVIEW RESULTS TO IMPORT ROWS
  // ====================================================

  const reviewedBatch = await importBatchService.applyStatementReview(
    workspaceId,
    batch.id,
    review,
  );

  // ====================================================
  // CREATE IMPORT SUGGESTIONS
  //
  // Advisory only.
  // Does not approve or commit any ImportRows.
  // ====================================================

  const importSuggestions = await createImportSuggestionsSafely({
    workspaceId,
    importBatch: reviewedBatch,
  });

  // ====================================================
  // PREVIEW RESPONSE
  // ====================================================

  return {
    duplicateFile: false,
    imported: false,

    importId: batch.id,
    status: reviewedBatch.status,

    fileName: file.originalname,
    sourceBank: batch.sourceBank,

    account: {
      id: account.id,
      name: account.name,
      institution: account.institution,
      currency: account.currency,
    },

    parsing: {
      totalRows: parsed.rows.length + parsed.errors.length,

      validRows: parsed.rows.length,

      failedRows: parsed.errors.length,

      errors: parsed.errors,
    },

    statementReview: review,

    importSuggestions,

    persisted: true,
    transactionsCreated: 0,

    batch: reviewedBatch,
  };
};

// ======================================================
// LIST IMPORTS
// ======================================================

const listImports = async (workspaceId) =>
  importBatchService.listBatches(workspaceId);

// ======================================================
// GET IMPORT
//
// Preserve ImportRows and persisted review Suggestions.
// ======================================================

const getImport = async (workspaceId, importId) => {
  const batch = await importBatchService.getBatch(workspaceId, importId);

  const importSuggestions = await getImportSuggestionsSafely(
    workspaceId,
    importId,
  );

  return {
    ...batch,

    suggestions: importSuggestions.suggestions,

    suggestionSummary: {
      available: importSuggestions.available,

      count: importSuggestions.count,

      error: importSuggestions.error,
    },
  };
};

// ======================================================
// SAVE IMPORT DECISIONS
//
// Approval is always revalidated server-side.
// ======================================================

const saveImportDecisions = async (workspaceId, importId, decisions) => {
  // ====================================================
  // SAVE USER DECISIONS
  // ====================================================

  await importBatchService.saveDecisions(workspaceId, importId, decisions);

  // ====================================================
  // RELOAD COMPLETE BATCH
  // ====================================================

  const batch = await importBatchService.getBatch(workspaceId, importId);

  // ====================================================
  // RE-RUN APPROVAL
  // ====================================================

  const approval = await statementApprovalService.approveStatement(
    workspaceId,
    {
      sourceBank: batch.sourceBank,
      accountId: batch.accountId,

      transactions: buildStatementTransactions(batch),

      decisions: buildSavedDecisions(batch),
    },
  );

  // ====================================================
  // UPDATE STATUS
  // ====================================================

  await importBatchService.setStatus(
    workspaceId,
    importId,

    approval.readyForImport ? "READY_TO_COMMIT" : "REVIEW_REQUIRED",
  );

  const updatedBatch = await importBatchService.getBatch(workspaceId, importId);

  // ====================================================
  // PRESERVE IMPORT SUGGESTIONS IN REVIEW STATE
  // ====================================================

  const importSuggestions = await getImportSuggestionsSafely(
    workspaceId,
    importId,
  );

  return {
    importId,

    status: updatedBatch.status,

    readyForImport: approval.readyForImport,

    approval,

    suggestions: importSuggestions.suggestions,

    suggestionSummary: {
      available: importSuggestions.available,

      count: importSuggestions.count,

      error: importSuggestions.error,
    },

    batch: updatedBatch,
  };
};

// ======================================================
// COMMIT IMPORT
//
// Statement Commit:
// - revalidates approval
// - creates canonical Transactions
// - handles duplicates/recovery
//
// ImportBatch:
// - links ImportRows to Transactions
// - records structural treatment
// - marks the batch COMMITTED
//
// Suggestions refresh only after these steps complete.
// ======================================================

const commitImport = async (workspaceId, importId) => {
  // ====================================================
  // LOAD BATCH
  // ====================================================

  const batch = await importBatchService.getBatch(workspaceId, importId);

  // ====================================================
  // ALREADY COMMITTED
  //
  // Never rerun the transaction commit.
  // ====================================================

  if (batch.status === "COMMITTED") {
    return {
      importId,
      alreadyCommitted: true,
      committed: true,
      status: "COMMITTED",
      batch,
    };
  }

  // ====================================================
  // MUST BE READY
  // ====================================================

  if (batch.status !== "READY_TO_COMMIT") {
    throw createError(
      `Import is not ready to commit. Current status: ${batch.status}.`,
      409,
    );
  }

  // ====================================================
  // COMMIT CONTEXT
  // ====================================================

  const commitContext = await importBatchService.getCommitContext(
    workspaceId,
    importId,
  );

  // ====================================================
  // DEFENSIVE IDEMPOTENCY
  // ====================================================

  if (commitContext.status === "COMMITTED") {
    const committedBatch = await importBatchService.getBatch(
      workspaceId,
      importId,
    );

    return {
      importId,
      alreadyCommitted: true,
      committed: true,
      status: "COMMITTED",
      batch: committedBatch,
    };
  }

  if (commitContext.status !== "READY_TO_COMMIT") {
    throw createError(
      `Import is not ready to commit. Current status: ${commitContext.status}.`,
      409,
    );
  }

  // ====================================================
  // RECONSTRUCT STATEMENT INPUT
  // ====================================================

  const transactions = buildStatementTransactions(batch);

  const decisions = buildSavedDecisions(batch);

  // ====================================================
  // CANONICAL STATEMENT COMMIT
  // ====================================================

  const result = await statementCommitService.commitStatement(workspaceId, {
    sourceBank: batch.sourceBank,

    accountId: batch.accountId,

    transactions,
    decisions,

    recoveryCreatedAfter: commitContext.recoveryCreatedAfter,
  });

  // ====================================================
  // COMMIT VALIDATION
  // ====================================================

  if (result.committed !== true) {
    throw createError("Statement commit did not complete successfully.", 500);
  }

  if (Number(result.summary?.unresolvedRows ?? 0) !== 0) {
    throw createError(
      "Statement commit unexpectedly returned unresolved rows.",
      409,
    );
  }

  // ====================================================
  // RECORD COMMIT RESULT
  //
  // This must succeed before Suggestions refresh.
  // ====================================================

  const updatedBatch = await importBatchService.recordCommitResult(
    workspaceId,
    importId,
    result,
  );

  // ====================================================
  // NEW: POST-COMMIT SUGGESTION REFRESH
  //
  // Financial commit has already completed.
  //
  // Refresh failures are captured and returned separately.
  // They never change the transaction commit result.
  // ====================================================

  const suggestionsRefresh = await refreshSuggestionsAfterCommittedImportSafely(
    {
      workspaceId,
      importId,

      beforeCommitBatch: batch,

      committedBatch: updatedBatch,
    },
  );

  // ====================================================
  // RESPONSE
  //
  // Preserve all existing fields.
  // Append suggestionsRefresh metadata.
  // ====================================================

  return {
    importId,

    alreadyCommitted: false,

    ...result,

    status: updatedBatch.status,

    batchStatus: updatedBatch.status,

    committedAt: updatedBatch.committedAt,

    batch: updatedBatch,

    suggestionsRefresh,
  };
};

// ======================================================
// EXPORT
// ======================================================

const importService = {
  importCsv,
  listImports,
  getImport,
  saveImportDecisions,
  commitImport,
};

export default importService;
