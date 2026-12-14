import prisma from "../../../config/database.js";
import statementApprovalService from "./statement.approval.service.js";

// ======================================================
// CONFIGURATION
// ======================================================

const TRANSACTION_TIMEOUT_MS = 20000;
const TRANSACTION_MAX_WAIT_MS = 25000;

// ======================================================
// ERROR
// ======================================================

const createError = (message, statusCode = 400) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
};

// ======================================================
// NORMALIZE DESCRIPTION
// ======================================================

const normalizeDescription = (value) => {
  return String(value ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
};

// ======================================================
// DATE RANGE
// ======================================================

const getDayRange = (value) => {
  const date = new Date(value);

  const start = new Date(
    Date.UTC(
      date.getUTCFullYear(),
      date.getUTCMonth(),
      date.getUTCDate(),
      0,
      0,
      0,
      0,
    ),
  );

  const end = new Date(start);
  end.setUTCDate(end.getUTCDate() + 1);

  return { start, end };
};

// ======================================================
// VERIFY ACCOUNT WORKSPACE
// ======================================================

const validateAccount = async ({ tx, workspaceId, accountId }) => {
  const account = await tx.account.findFirst({
    where: {
      id: accountId,
      workspaceId,
    },
    select: {
      id: true,
      name: true,
    },
  });

  if (!account) {
    throw createError("Account not found in this workspace.", 404);
  }

  return account;
};

// ======================================================
// VERIFY CATEGORY
// ======================================================

const validateCategory = async ({ tx, workspaceId, categoryId }) => {
  if (!categoryId) {
    return null;
  }

  const category = await tx.category.findFirst({
    where: {
      id: categoryId,
      workspaceId,
    },
    select: {
      id: true,
      name: true,
    },
  });

  if (!category) {
    throw createError("Category not found in this workspace.", 404);
  }

  return category;
};

// ======================================================
// FIND EXISTING MERCHANT
// ======================================================

const findExistingMerchant = async ({ tx, workspaceId, merchantName }) => {
  if (!merchantName) {
    return null;
  }

  const merchants = await tx.merchant.findMany({
    where: {
      workspaceId,
    },
    select: {
      id: true,
      name: true,
    },
  });

  const target = normalizeDescription(merchantName);

  return (
    merchants.find(
      (merchant) => normalizeDescription(merchant.name) === target,
    ) ?? null
  );
};

// ======================================================
// FIND EXISTING TRANSACTION CANDIDATES
//
// Fallback transaction fingerprint:
//
// - Account
// - Booking date
// - Direction
// - Amount
// - Normalized description
//
// A provider transaction ID can replace this fingerprint
// when reliable source identifiers are available.
// ======================================================

const findExistingCandidates = async ({ tx, workspaceId, transaction }) => {
  const { start, end } = getDayRange(transaction.bookedAt);

  const candidates = await tx.transaction.findMany({
    where: {
      accountId: transaction.accountId,
      account: {
        workspaceId,
      },
      bookedAt: {
        gte: start,
        lt: end,
      },
      direction: transaction.direction,
      amount: transaction.amount,
    },
    select: {
      id: true,
      description: true,
      bookedAt: true,
      amount: true,
      direction: true,
      createdAt: true,
    },
    orderBy: {
      createdAt: "asc",
    },
  });

  const targetDescription = normalizeDescription(transaction.description);

  return candidates.filter(
    (candidate) =>
      normalizeDescription(candidate.description) === targetDescription,
  );
};

// ======================================================
// FIND NORMAL DUPLICATE
// ======================================================

const findExistingDuplicate = async ({ tx, workspaceId, transaction }) => {
  const candidates = await findExistingCandidates({
    tx,
    workspaceId,
    transaction,
  });

  return candidates[0] ?? null;
};

// ======================================================
// FIND RECOVERY CANDIDATE
//
// Used when retrying an interrupted import.
//
// A transaction created after the ImportBatch started
// may be reused if it matches the current import row.
//
// claimedTransactionIds ensures two separate import
// rows cannot recover the same transaction.
// ======================================================

const findRecoveryCandidate = async ({
  tx,
  workspaceId,
  transaction,
  recoveryCreatedAfter,
  claimedTransactionIds,
}) => {
  if (!recoveryCreatedAfter) {
    return null;
  }

  const threshold = new Date(recoveryCreatedAfter);

  if (Number.isNaN(threshold.getTime())) {
    throw createError("Invalid commit recovery timestamp.");
  }

  const candidates = await findExistingCandidates({
    tx,
    workspaceId,
    transaction,
  });

  return (
    candidates.find(
      (candidate) =>
        candidate.createdAt >= threshold &&
        !claimedTransactionIds.has(candidate.id),
    ) ?? null
  );
};

// ======================================================
// CREATE NORMAL TRANSACTION
// ======================================================

const createTransaction = async ({ tx, workspaceId, transaction }) => {
  // ====================================================
  // VALIDATE ACCOUNT
  // ====================================================

  await validateAccount({
    tx,
    workspaceId,
    accountId: transaction.accountId,
  });

  // ====================================================
  // VALIDATE CATEGORY
  // ====================================================

  await validateCategory({
    tx,
    workspaceId,
    categoryId: transaction.categoryId,
  });

  // ====================================================
  // RESOLVE MERCHANT
  // ====================================================

  const merchant = await findExistingMerchant({
    tx,
    workspaceId,
    merchantName: transaction.merchantName,
  });

  // ====================================================
  // CREATE TRANSACTION
  // ====================================================

  return tx.transaction.create({
    data: {
      accountId: transaction.accountId,
      categoryId: transaction.categoryId ?? null,
      merchantId: merchant?.id ?? null,
      merchantName: transaction.merchantName ?? merchant?.name ?? null,
      bookedAt: new Date(transaction.bookedAt),
      description: transaction.description,
      amount: transaction.amount,
      direction: transaction.direction,
      status: "POSTED",
    },
    select: {
      id: true,
      accountId: true,
      categoryId: true,
      merchantId: true,
      amount: true,
      direction: true,
      status: true,
      description: true,
      merchantName: true,
      bookedAt: true,
      createdAt: true,
    },
  });
};

// ======================================================
// STRUCTURAL RESPONSE
//
// Confirmed financial events are not inserted as
// ordinary income or spending transactions.
//
// Future dedicated models may include:
// - TransferLink
// - CardSettlement
// - RefundLink
// - ReversalLink
// ======================================================

const addPersistenceInfo = (rows, exclusionReason) => {
  return (rows ?? []).map((row) => ({
    ...row,
    persisted: false,
    exclusionReason,
  }));
};

// ======================================================
// COMMIT STATEMENT
// ======================================================

const commitStatement = async (workspaceId, data) => {
  try {
    console.log("STATEMENT COMMIT START");
    console.log("Workspace:", workspaceId);
    console.log("Account:", data.accountId);
    console.log("Rows:", data.transactions.length);

    // ==================================================
    // RE-RUN APPROVAL SERVER-SIDE
    //
    // Never trust an approval result supplied by a
    // frontend application.
    // ==================================================

    const approval = await statementApprovalService.approveStatement(
      workspaceId,
      data,
    );

    console.log("Statement approval:", {
      readyForImport: approval.readyForImport,
      importReady: approval.importReadyTransactions.length,
      confirmedTransfers: approval.confirmedTransfers?.length ?? 0,
      confirmedCardPayments: approval.confirmedCardPayments?.length ?? 0,
      confirmedRefunds: approval.confirmedRefunds?.length ?? 0,
      confirmedReversals: approval.confirmedReversals?.length ?? 0,
      ignored: approval.ignoredRows.length,
      unresolved: approval.unresolvedRows.length,
    });

    // ==================================================
    // DO NOT COMMIT PARTIAL APPROVAL
    // ==================================================

    if (!approval.readyForImport) {
      const error = createError(
        "Statement cannot be committed because some rows still require review.",
        409,
      );

      error.unresolvedRows = approval.unresolvedRows;

      throw error;
    }

    const created = [];
    const duplicates = [];
    const recovered = [];

    // ==================================================
    // CLAIMED TRANSACTION IDS
    //
    // This protects repeated legitimate transactions
    // from being linked to the same canonical record.
    // ==================================================

    const claimedTransactionIds = new Set();

    // ==================================================
    // OPTIONAL RECOVERY WINDOW
    //
    // Supplied by the ImportBatch service.
    // ==================================================

    const recoveryCreatedAfter = data.recoveryCreatedAfter ?? null;

    // ==================================================
    // DATABASE TRANSACTION
    //
    // UPDATED:
    // Prisma interactive transaction timeout = 15s
    // Maximum wait for transaction acquisition = 10s
    //
    // All normal transaction creation stays atomic.
    // ==================================================

    await prisma.$transaction(
      async (tx) => {
        // ================================================
        // VERIFY ACCOUNT
        // ================================================

        await validateAccount({
          tx,
          workspaceId,
          accountId: approval.account.id,
        });

        // ================================================
        // NORMAL TRANSACTIONS ONLY
        // ================================================

        for (const transaction of approval.importReadyTransactions) {
          // ==============================================
          // USER-CONFIRMED REPEATED TRANSACTION
          // ==============================================

          if (transaction.duplicateOverride === true) {
            const recoveryCandidate = await findRecoveryCandidate({
              tx,
              workspaceId,
              transaction,
              recoveryCreatedAfter,
              claimedTransactionIds,
            });

            if (recoveryCandidate) {
              claimedTransactionIds.add(recoveryCandidate.id);

              recovered.push({
                rowNumber: transaction.rowNumber,
                existingTransactionId: recoveryCandidate.id,
                bookedAt: transaction.bookedAt,
                description: transaction.description,
                amount: transaction.amount,
                direction: transaction.direction,
                reason:
                  "Recovered canonical transaction from an interrupted import commit.",
              });

              continue;
            }

            // ============================================
            // USER CONFIRMED THE REPEATED TRANSACTION
            //
            // Create a new canonical transaction if
            // no recovery candidate exists.
            // ============================================

            const createdTransaction = await createTransaction({
              tx,
              workspaceId,
              transaction,
            });

            claimedTransactionIds.add(createdTransaction.id);

            created.push({
              rowNumber: transaction.rowNumber,
              approvalSource: transaction.approvalSource,
              duplicateOverride: true,
              transaction: createdTransaction,
            });

            continue;
          }

          // ==============================================
          // NORMAL DUPLICATE CHECK
          // ==============================================

          const existing = await findExistingDuplicate({
            tx,
            workspaceId,
            transaction,
          });

          if (existing) {
            duplicates.push({
              rowNumber: transaction.rowNumber,
              existingTransactionId: existing.id,
              bookedAt: transaction.bookedAt,
              description: transaction.description,
              amount: transaction.amount,
              direction: transaction.direction,
              reason: "Matching statement transaction already exists.",
            });

            continue;
          }

          // ==============================================
          // CREATE NEW CANONICAL TRANSACTION
          // ==============================================

          const createdTransaction = await createTransaction({
            tx,
            workspaceId,
            transaction,
          });

          claimedTransactionIds.add(createdTransaction.id);

          created.push({
            rowNumber: transaction.rowNumber,
            approvalSource: transaction.approvalSource,
            duplicateOverride: false,
            transaction: createdTransaction,
          });
        }
      },
      {
        maxWait: TRANSACTION_MAX_WAIT_MS,
        timeout: TRANSACTION_TIMEOUT_MS,
      },
    );

    // ==================================================
    // CONFIRMED TRANSFERS
    // ==================================================

    const confirmedTransfers = addPersistenceInfo(
      approval.confirmedTransfers,
      "Confirmed internal transfer. Excluded from ordinary income and spending.",
    );

    // ==================================================
    // CONFIRMED CARD PAYMENTS
    // ==================================================

    const confirmedCardPayments = addPersistenceInfo(
      approval.confirmedCardPayments,
      "Confirmed credit-card settlement. Excluded from ordinary spending to prevent double counting.",
    );

    // ==================================================
    // CONFIRMED REFUNDS
    // ==================================================

    const confirmedRefunds = addPersistenceInfo(
      approval.confirmedRefunds,
      "Confirmed refund. Preserved as a structural financial event rather than ordinary income.",
    );

    // ==================================================
    // CONFIRMED REVERSALS
    // ==================================================

    const confirmedReversals = addPersistenceInfo(
      approval.confirmedReversals,
      "Confirmed reversal. Preserved as a structural financial event rather than ordinary income.",
    );

    // ==================================================
    // BUILD COMMIT RESULT
    // ==================================================

    const result = {
      sourceBank: approval.sourceBank,
      account: approval.account,

      committed: true,

      summary: {
        approvedNormalTransactions: approval.importReadyTransactions.length,

        createdTransactions: created.length,

        duplicatesSkipped: duplicates.length,

        recoveredTransactions: recovered.length,

        confirmedTransfersExcluded: confirmedTransfers.length,

        confirmedCardPaymentsExcluded: confirmedCardPayments.length,

        confirmedRefundsExcluded: confirmedRefunds.length,

        confirmedReversalsExcluded: confirmedReversals.length,

        ignoredRows: approval.ignoredRows.length,

        unresolvedRows: 0,
      },

      created,
      duplicates,
      recovered,

      confirmedTransfers,
      confirmedCardPayments,
      confirmedRefunds,
      confirmedReversals,

      ignoredRows: approval.ignoredRows,

      commitVersion: "STATEMENT_COMMIT_V3",
    };

    console.log("STATEMENT COMMIT SUCCESS:", result.summary);

    return result;
  } catch (error) {
    console.error("STATEMENT COMMIT SERVICE FAILED:");

    console.error(error);

    throw error;
  }
};

// ======================================================
// EXPORT
// ======================================================

const statementCommitService = {
  commitStatement,
};

export default statementCommitService;
