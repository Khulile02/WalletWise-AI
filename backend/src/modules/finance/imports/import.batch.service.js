import crypto from "node:crypto";
import prisma from "../../../config/database.js";

// ======================================================
// PRISMA TRANSACTION CONFIGURATION
// ======================================================
//
// timeout: Maximum execution time for an interactive
//          transaction.
//
// maxWait: Maximum wait to acquire a transaction.
//
// These settings are intended to accommodate the
// WalletWise 1,000-transaction import test.
// ======================================================

const TRANSACTION_TIMEOUT_MS = 20000;
const TRANSACTION_MAX_WAIT_MS = 25000;

const transactionOptions = {
  maxWait: TRANSACTION_MAX_WAIT_MS,
  timeout: TRANSACTION_TIMEOUT_MS,
};

// ======================================================
// ERROR HELPER
// ======================================================

const createError = (message, statusCode = 400) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
};

// ======================================================
// HASH FILE
// ======================================================

const calculateFileHash = (buffer) => {
  if (!buffer) {
    throw createError("Import file buffer is required.");
  }

  return crypto.createHash("sha256").update(buffer).digest("hex");
};

// ======================================================
// NORMALIZE DESCRIPTION
// ======================================================

const normalizeDescription = (value) =>
  String(value ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

// ======================================================
// ACCOUNT SELECT
// ======================================================

const accountSelect = {
  id: true,
  name: true,
  institution: true,
  accountType: true,
  currency: true,
};

// ======================================================
// FIND EXISTING IMPORT FILE
// ======================================================

const findExistingBatch = async ({ workspaceId, accountId, fileHash }) => {
  return prisma.importBatch.findFirst({
    where: {
      workspaceId,
      accountId,
      fileHash,
    },

    include: {
      account: {
        select: accountSelect,
      },

      rows: {
        orderBy: {
          rowNumber: "asc",
        },

        include: {
          committedTransaction: {
            select: {
              id: true,
              description: true,
              amount: true,
              direction: true,
              status: true,
            },
          },
        },
      },
    },
  });
};

// ======================================================
// CREATE IMPORT BATCH
// ======================================================

const createBatch = async (
  workspaceId,
  { account, sourceBank, file, transactions, parseErrors = [] },
) => {
  if (!file) {
    throw createError("Import file is required.");
  }

  if (!account) {
    throw createError("Import account is required.");
  }

  if (!Array.isArray(transactions)) {
    throw createError("Normalised transactions are required.");
  }

  const fileHash = calculateFileHash(file.buffer);

  const existing = await findExistingBatch({
    workspaceId,
    accountId: account.id,
    fileHash,
  });

  if (existing) {
    return {
      duplicateFile: true,
      batch: existing,
    };
  }

  const totalRows = transactions.length + parseErrors.length;

  const batch = await prisma.importBatch.create({
    data: {
      workspaceId,
      accountId: account.id,

      sourceBank: sourceBank ?? account.institution ?? null,

      originalFilename: file.originalname,

      mimeType: file.mimetype ?? null,

      fileSize: file.size ?? file.buffer?.length ?? null,

      fileHash,
      status: "UPLOADED",
      totalRows,
      validRows: transactions.length,
      failedRows: parseErrors.length,
      parseErrors,

      rows: {
        create: transactions.map((transaction, index) => ({
          rowNumber: transaction.rowNumber ?? index + 1,

          sourceRowNumber: transaction.sourceRowNumber ?? null,

          bookedAt: new Date(transaction.bookedAt),

          description: transaction.description,

          normalizedDescription: normalizeDescription(transaction.description),

          reference: transaction.reference ?? null,

          amount: transaction.amount,

          direction: transaction.direction,

          balance: transaction.balance ?? null,
        })),
      },
    },

    include: {
      account: {
        select: accountSelect,
      },

      rows: {
        orderBy: {
          rowNumber: "asc",
        },
      },
    },
  });

  return {
    duplicateFile: false,
    batch,
  };
};

// ======================================================
// APPLY STATEMENT REVIEW
//
// UPDATED: 20-second interactive transaction timeout.
//
// This persists analysis, not canonical transactions.
// ======================================================

const applyStatementReview = async (workspaceId, importBatchId, review) => {
  const batch = await prisma.importBatch.findFirst({
    where: {
      id: importBatchId,
      workspaceId,
    },

    select: {
      id: true,
      status: true,
    },
  });

  if (!batch) {
    throw createError("Import batch not found.", 404);
  }

  if (batch.status === "COMMITTED") {
    throw createError("This import has already been committed.", 409);
  }

  await prisma.$transaction(async (tx) => {
    for (const reviewedRow of review.transactions) {
      await tx.importRow.update({
        where: {
          importBatchId_rowNumber: {
            importBatchId,
            rowNumber: reviewedRow.rowNumber,
          },
        },

        data: {
          financialTreatment: reviewedRow.financialTreatment ?? null,

          reviewRequired: reviewedRow.reviewRequired === true,

          reviewData: {
            detectedMerchant: reviewedRow.detectedMerchant ?? null,

            suggestedCategory: reviewedRow.suggestedCategory ?? null,

            aiSuggestion: reviewedRow.aiSuggestion ?? null,

            flags: reviewedRow.flags ?? [],

            confidence: reviewedRow.confidence ?? 0,
          },
        },
      });
    }

    await tx.importBatch.update({
      where: {
        id: importBatchId,
      },

      data: {
        status:
          review.summary.rowsNeedingReview > 0
            ? "REVIEW_REQUIRED"
            : "READY_TO_COMMIT",

        analysisVersion: review.analysisVersion ?? null,
      },
    });
  }, transactionOptions);

  return getBatch(workspaceId, importBatchId);
};

// ======================================================
// GET IMPORT BATCH
// ======================================================

const getBatch = async (workspaceId, importBatchId) => {
  const batch = await prisma.importBatch.findFirst({
    where: {
      id: importBatchId,
      workspaceId,
    },

    include: {
      account: {
        select: accountSelect,
      },

      rows: {
        orderBy: {
          rowNumber: "asc",
        },

        include: {
          committedTransaction: {
            select: {
              id: true,
              description: true,
              amount: true,
              direction: true,
              status: true,
            },
          },
        },
      },
    },
  });

  if (!batch) {
    throw createError("Import batch not found.", 404);
  }

  return batch;
};

// ======================================================
// LIST IMPORT BATCHES
// ======================================================

const listBatches = async (workspaceId) => {
  return prisma.importBatch.findMany({
    where: {
      workspaceId,
    },

    orderBy: {
      createdAt: "desc",
    },

    include: {
      account: {
        select: accountSelect,
      },

      _count: {
        select: {
          rows: true,
        },
      },
    },
  });
};

// ======================================================
// SAVE IMPORT DECISIONS
//
// UPDATED: 20-second interactive transaction timeout.
//
// Explicit user decisions are saved atomically.
// ======================================================

const saveDecisions = async (workspaceId, importBatchId, decisions) => {
  const batch = await prisma.importBatch.findFirst({
    where: {
      id: importBatchId,
      workspaceId,
    },

    include: {
      rows: {
        select: {
          rowNumber: true,
        },
      },
    },
  });

  if (!batch) {
    throw createError("Import batch not found.", 404);
  }

  if (batch.status === "COMMITTED") {
    throw createError("This import has already been committed.", 409);
  }

  const rowNumbers = new Set(batch.rows.map((row) => row.rowNumber));

  for (const decision of decisions) {
    if (!rowNumbers.has(decision.rowNumber)) {
      throw createError(
        `Import row ${decision.rowNumber} does not exist in this batch.`,
      );
    }
  }

  await prisma.$transaction(async (tx) => {
    for (const decision of decisions) {
      await tx.importRow.update({
        where: {
          importBatchId_rowNumber: {
            importBatchId,
            rowNumber: decision.rowNumber,
          },
        },

        data: {
          decision: decision.action,

          decisionCategoryId: decision.categoryId ?? null,

          decisionMerchantName: decision.merchantName ?? null,

          decisionNote: decision.note ?? null,
        },
      });
    }
  }, transactionOptions);

  return getBatch(workspaceId, importBatchId);
};

// ======================================================
// SET IMPORT STATUS
// ======================================================

const setStatus = async (workspaceId, importBatchId, status) => {
  const batch = await prisma.importBatch.findFirst({
    where: {
      id: importBatchId,
      workspaceId,
    },

    select: {
      id: true,
      status: true,
    },
  });

  if (!batch) {
    throw createError("Import batch not found.", 404);
  }

  if (batch.status === "COMMITTED" && status !== "COMMITTED") {
    throw createError(
      "A committed import cannot be moved back to another status.",
      409,
    );
  }

  return prisma.importBatch.update({
    where: {
      id: importBatchId,
    },

    data: {
      status,
    },
  });
};

// ======================================================
// GET COMMIT CONTEXT
//
// The batch creation date provides a lower boundary
// for interrupted-commit recovery candidates.
// ======================================================

const getCommitContext = async (workspaceId, importBatchId) => {
  const batch = await prisma.importBatch.findFirst({
    where: {
      id: importBatchId,
      workspaceId,
    },

    select: {
      id: true,
      status: true,
      createdAt: true,
      committedAt: true,
      accountId: true,
    },
  });

  if (!batch) {
    throw createError("Import batch not found.", 404);
  }

  return {
    importBatchId: batch.id,

    status: batch.status,

    accountId: batch.accountId,

    createdAt: batch.createdAt,

    committedAt: batch.committedAt,

    recoveryCreatedAfter: batch.createdAt,
  };
};

// ======================================================
// COMMIT RESULT HELPERS
// ======================================================

const getRowNumber = (item) => {
  const rowNumber = Number(item?.rowNumber);

  if (!Number.isInteger(rowNumber) || rowNumber < 1) {
    throw createError("Commit result contains an invalid row number.");
  }

  return rowNumber;
};

// ======================================================
// REGISTER RESULT ROW
//
// Every valid ImportRow must occur exactly once
// across all commit-result buckets.
// ======================================================

const registerResultRows = ({ items, label, accounted, validRowNumbers }) => {
  for (const item of items) {
    const rowNumber = getRowNumber(item);

    if (!validRowNumbers.has(rowNumber)) {
      throw createError(
        `Commit result ${label} references unknown import row ${rowNumber}.`,
      );
    }

    if (accounted.has(rowNumber)) {
      throw createError(
        `Import row ${rowNumber} appears more than once in the commit result.`,
      );
    }

    accounted.add(rowNumber);
  }
};

// ======================================================
// UPDATE IMPORT ROW
// ======================================================

const updateImportRow = async ({ tx, importBatchId, rowNumber, data }) => {
  const row = await tx.importRow.findUnique({
    where: {
      importBatchId_rowNumber: {
        importBatchId,
        rowNumber,
      },
    },

    select: {
      id: true,
    },
  });

  if (!row) {
    throw createError(`Import row ${rowNumber} does not exist in this batch.`);
  }

  return tx.importRow.update({
    where: {
      importBatchId_rowNumber: {
        importBatchId,
        rowNumber,
      },
    },

    data,
  });
};

// ======================================================
// RECORD CANONICAL TRANSACTION LINK
// ======================================================

const linkCanonicalTransaction = async ({
  tx,
  importBatchId,
  rowNumber,
  transactionId,
}) => {
  if (!transactionId) {
    throw createError(
      `Canonical transaction ID is missing for import row ${rowNumber}.`,
    );
  }

  await updateImportRow({
    tx,
    importBatchId,
    rowNumber,

    data: {
      committedTransactionId: transactionId,
      reviewRequired: false,
    },
  });
};

// ======================================================
// RECORD CONFIRMED STRUCTURAL ROW
// ======================================================

const recordStructuralRow = async ({
  tx,
  importBatchId,
  item,
  financialTreatment,
}) => {
  await updateImportRow({
    tx,
    importBatchId,

    rowNumber: item.rowNumber,

    data: {
      committedTransactionId: null,
      financialTreatment,
      reviewRequired: false,
    },
  });
};

// ======================================================
// RECORD IGNORED ROW
// ======================================================

const recordIgnoredRow = async ({ tx, importBatchId, item }) => {
  await updateImportRow({
    tx,
    importBatchId,

    rowNumber: item.rowNumber,

    data: {
      committedTransactionId: null,
      financialTreatment: "IGNORED",
      reviewRequired: false,
    },
  });
};

// ======================================================
// RECORD COMMIT RESULT
//
// IMPORTANT:
//
// - Canonical transactions already exist at this point.
// - This function records the outcome of each ImportRow.
// - Every ImportRow must be accounted for.
// - The batch is marked COMMITTED last.
//
// UPDATED:
// timeout = 20000 ms
// maxWait = 25000 ms
// ======================================================

const recordCommitResult = async (workspaceId, importBatchId, commitResult) => {
  if (!commitResult || commitResult.committed !== true) {
    throw createError("A successful statement commit result is required.");
  }

  if (Number(commitResult.summary?.unresolvedRows ?? 0) !== 0) {
    throw createError(
      "Cannot record a commit result that still contains unresolved rows.",
      409,
    );
  }

  // ====================================================
  // LOAD EXISTING BATCH
  // ====================================================

  const batch = await prisma.importBatch.findFirst({
    where: {
      id: importBatchId,
      workspaceId,
    },

    select: {
      id: true,
      status: true,
      committedAt: true,

      rows: {
        select: {
          rowNumber: true,
          committedTransactionId: true,
        },

        orderBy: {
          rowNumber: "asc",
        },
      },
    },
  });

  if (!batch) {
    throw createError("Import batch not found.", 404);
  }

  // ====================================================
  // IDEMPOTENT RESULT
  // ====================================================

  if (batch.status === "COMMITTED") {
    return getBatch(workspaceId, importBatchId);
  }

  // ====================================================
  // NORMALIZE COMMIT RESULT ARRAYS
  // ====================================================

  const created = Array.isArray(commitResult.created)
    ? commitResult.created
    : [];

  const duplicates = Array.isArray(commitResult.duplicates)
    ? commitResult.duplicates
    : [];

  const recovered = Array.isArray(commitResult.recovered)
    ? commitResult.recovered
    : [];

  const confirmedTransfers = Array.isArray(commitResult.confirmedTransfers)
    ? commitResult.confirmedTransfers
    : [];

  const confirmedCardPayments = Array.isArray(
    commitResult.confirmedCardPayments,
  )
    ? commitResult.confirmedCardPayments
    : [];

  const confirmedRefunds = Array.isArray(commitResult.confirmedRefunds)
    ? commitResult.confirmedRefunds
    : [];

  const confirmedReversals = Array.isArray(commitResult.confirmedReversals)
    ? commitResult.confirmedReversals
    : [];

  const ignoredRows = Array.isArray(commitResult.ignoredRows)
    ? commitResult.ignoredRows
    : [];

  // ====================================================
  // VERIFY ALL IMPORT ROWS
  // ====================================================

  const validRowNumbers = new Set(batch.rows.map((row) => row.rowNumber));

  const accounted = new Set();

  registerResultRows({
    items: created,
    label: "created",
    accounted,
    validRowNumbers,
  });

  registerResultRows({
    items: duplicates,
    label: "duplicates",
    accounted,
    validRowNumbers,
  });

  registerResultRows({
    items: recovered,
    label: "recovered",
    accounted,
    validRowNumbers,
  });

  registerResultRows({
    items: confirmedTransfers,
    label: "confirmedTransfers",
    accounted,
    validRowNumbers,
  });

  registerResultRows({
    items: confirmedCardPayments,
    label: "confirmedCardPayments",
    accounted,
    validRowNumbers,
  });

  registerResultRows({
    items: confirmedRefunds,
    label: "confirmedRefunds",
    accounted,
    validRowNumbers,
  });

  registerResultRows({
    items: confirmedReversals,
    label: "confirmedReversals",
    accounted,
    validRowNumbers,
  });

  registerResultRows({
    items: ignoredRows,
    label: "ignoredRows",
    accounted,
    validRowNumbers,
  });

  // ====================================================
  // VERIFY NO IMPORT ROW IS MISSING
  // ====================================================

  const missingRows = batch.rows
    .map((row) => row.rowNumber)
    .filter((rowNumber) => !accounted.has(rowNumber));

  if (missingRows.length > 0) {
    throw createError(
      `Commit result is incomplete. Import rows not accounted for: ${missingRows.join(", ")}.`,
      409,
    );
  }

  // ====================================================
  // ATOMIC METADATA FINALIZATION
  //
  // If any row update fails, all metadata changes
  // inside this transaction are rolled back.
  // ====================================================

  await prisma.$transaction(async (tx) => {
    // =================================================
    // NEW TRANSACTIONS
    // =================================================

    for (const item of created) {
      await linkCanonicalTransaction({
        tx,
        importBatchId,

        rowNumber: item.rowNumber,

        transactionId: item.transaction?.id,
      });
    }

    // =================================================
    // DUPLICATE TRANSACTIONS
    // =================================================

    for (const duplicate of duplicates) {
      await linkCanonicalTransaction({
        tx,
        importBatchId,

        rowNumber: duplicate.rowNumber,

        transactionId: duplicate.existingTransactionId,
      });
    }

    // =================================================
    // RECOVERED TRANSACTIONS
    // =================================================

    for (const recoveredItem of recovered) {
      await linkCanonicalTransaction({
        tx,
        importBatchId,

        rowNumber: recoveredItem.rowNumber,

        transactionId: recoveredItem.existingTransactionId,
      });
    }

    // =================================================
    // CONFIRMED TRANSFERS
    // =================================================

    for (const transfer of confirmedTransfers) {
      await recordStructuralRow({
        tx,
        importBatchId,
        item: transfer,

        financialTreatment: "CONFIRMED_TRANSFER",
      });
    }

    // =================================================
    // CONFIRMED CARD PAYMENTS
    // =================================================

    for (const cardPayment of confirmedCardPayments) {
      await recordStructuralRow({
        tx,
        importBatchId,
        item: cardPayment,

        financialTreatment: "CONFIRMED_CARD_PAYMENT",
      });
    }

    // =================================================
    // CONFIRMED REFUNDS
    // =================================================

    for (const refund of confirmedRefunds) {
      await recordStructuralRow({
        tx,
        importBatchId,
        item: refund,

        financialTreatment: "CONFIRMED_REFUND",
      });
    }

    // =================================================
    // CONFIRMED REVERSALS
    // =================================================

    for (const reversal of confirmedReversals) {
      await recordStructuralRow({
        tx,
        importBatchId,
        item: reversal,

        financialTreatment: "CONFIRMED_REVERSAL",
      });
    }

    // =================================================
    // IGNORED TRANSACTIONS
    // =================================================

    for (const ignored of ignoredRows) {
      await recordIgnoredRow({
        tx,
        importBatchId,
        item: ignored,
      });
    }

    // =================================================
    // MARK BATCH COMMITTED LAST
    // =================================================

    await tx.importBatch.update({
      where: {
        id: importBatchId,
      },

      data: {
        status: "COMMITTED",
        committedAt: new Date(),
      },
    });
  }, transactionOptions);

  return getBatch(workspaceId, importBatchId);
};

// ======================================================
// EXPORT
// ======================================================

const importBatchService = {
  createBatch,
  applyStatementReview,
  getBatch,
  listBatches,
  saveDecisions,
  setStatus,
  getCommitContext,
  recordCommitResult,
};

export default importBatchService;
