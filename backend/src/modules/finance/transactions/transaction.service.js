import transactionRepository from "./transaction.repository.js";

// FORMAT TRANSACTION

const mapTransaction = (transaction) => {
  return {
    id: transaction.id,

    accountId: transaction.accountId,

    categoryId: transaction.categoryId,

    merchantId: transaction.merchantId,

    amount: transaction.amount.toString(),

    description: transaction.description,

    merchantName: transaction.merchantName,

    direction: transaction.direction,

    status: transaction.status,

    bookedAt: transaction.bookedAt,

    account: transaction.account
      ? {
          id: transaction.account.id,

          name: transaction.account.name,

          institution: transaction.account.institution,

          accountType: transaction.account.accountType,

          currency: transaction.account.currency,
        }
      : null,

    category: transaction.category
      ? {
          id: transaction.category.id,

          name: transaction.category.name,

          description: transaction.category.description,

          categoryType: transaction.category.categoryType,
        }
      : null,

    merchant: transaction.merchant
      ? {
          id: transaction.merchant.id,

          name: transaction.merchant.name,

          normalizedName: transaction.merchant.normalizedName,
        }
      : null,

    createdAt: transaction.createdAt,

    updatedAt: transaction.updatedAt,
  };
};

// VALIDATE ACCOUNT

const validateAccount = async (workspaceId, accountId) => {
  const account = await transactionRepository.findAccountById(
    workspaceId,
    accountId,
  );

  if (!account) {
    const error = new Error("Account not found.");

    error.statusCode = 404;

    throw error;
  }

  return account;
};

// VALIDATE CATEGORY

const validateCategory = async (workspaceId, categoryId) => {
  if (!categoryId) {
    return null;
  }

  const category = await transactionRepository.findCategoryById(
    workspaceId,
    categoryId,
  );

  if (!category) {
    const error = new Error("Category not found.");

    error.statusCode = 404;

    throw error;
  }

  return category;
};

// VALIDATE MERCHANT

const validateMerchant = async (workspaceId, merchantId) => {
  if (!merchantId) {
    return null;
  }

  const merchant = await transactionRepository.findMerchantById(
    workspaceId,
    merchantId,
  );

  if (!merchant) {
    const error = new Error("Merchant not found.");

    error.statusCode = 404;

    throw error;
  }

  return merchant;
};

// CREATE TRANSACTION

const createTransaction = async (workspaceId, transactionData) => {
  // CHECK ACCOUNT
  await validateAccount(workspaceId, transactionData.accountId);

  // CHECK CATEGORY
  if (transactionData.categoryId) {
    await validateCategory(workspaceId, transactionData.categoryId);
  }

  let merchant = null;

  // CHECK MERCHANT
  if (transactionData.merchantId) {
    merchant = await validateMerchant(workspaceId, transactionData.merchantId);
  }

  const data = {
    ...transactionData,
  };

  // USE MERCHANT NAME AUTOMATICALLY
  if (merchant && !data.merchantName) {
    data.merchantName = merchant.name;
  }

  // USE MERCHANT DEFAULT CATEGORY
  if (merchant && !data.categoryId && merchant.defaultCategoryId) {
    await validateCategory(workspaceId, merchant.defaultCategoryId);

    data.categoryId = merchant.defaultCategoryId;
  }

  const transaction = await transactionRepository.create(data);

  return mapTransaction(transaction);
};

// GET ALL TRANSACTIONS

const getTransactions = async (workspaceId) => {
  const transactions = await transactionRepository.findAll(workspaceId);

  return transactions.map(mapTransaction);
};

// GET ONE TRANSACTION

const getTransaction = async (workspaceId, transactionId) => {
  const transaction = await transactionRepository.findById(
    workspaceId,
    transactionId,
  );

  if (!transaction) {
    const error = new Error("Transaction not found.");

    error.statusCode = 404;

    throw error;
  }

  return mapTransaction(transaction);
};

// UPDATE TRANSACTION

const updateTransaction = async (
  workspaceId,
  transactionId,
  transactionData,
) => {
  const existingTransaction = await transactionRepository.findById(
    workspaceId,
    transactionId,
  );

  if (!existingTransaction) {
    const error = new Error("Transaction not found.");

    error.statusCode = 404;

    throw error;
  }

  // CHECK NEW ACCOUNT
  if (transactionData.accountId) {
    await validateAccount(workspaceId, transactionData.accountId);
  }

  // CHECK NEW CATEGORY
  if (
    transactionData.categoryId !== undefined &&
    transactionData.categoryId !== null
  ) {
    await validateCategory(workspaceId, transactionData.categoryId);
  }

  let merchant = null;

  // CHECK NEW MERCHANT
  if (
    transactionData.merchantId !== undefined &&
    transactionData.merchantId !== null
  ) {
    merchant = await validateMerchant(workspaceId, transactionData.merchantId);
  }

  const data = {
    ...transactionData,
  };

  // AUTO-FILL MERCHANT NAME
  if (merchant && transactionData.merchantName === undefined) {
    data.merchantName = merchant.name;
  }

  // AUTO-USE DEFAULT CATEGORY
  if (
    merchant &&
    transactionData.categoryId === undefined &&
    merchant.defaultCategoryId
  ) {
    await validateCategory(workspaceId, merchant.defaultCategoryId);

    data.categoryId = merchant.defaultCategoryId;
  }

  // CLEAR MERCHANT NAME IF MERCHANT CLEARED
  if (
    transactionData.merchantId === null &&
    transactionData.merchantName === undefined
  ) {
    data.merchantName = null;
  }

  const transaction = await transactionRepository.update(
    workspaceId,
    transactionId,
    data,
  );

  return mapTransaction(transaction);
};

// DELETE TRANSACTION

const deleteTransaction = async (workspaceId, transactionId) => {
  const transaction = await transactionRepository.delete(
    workspaceId,
    transactionId,
  );

  if (!transaction) {
    const error = new Error("Transaction not found.");

    error.statusCode = 404;

    throw error;
  }

  return mapTransaction(transaction);
};

// ONGOING SUGGESTIONS

// PARSE REFERENCE DATE
//
// referenceDate is optional.
//
// Examples:
//
// 2026-10-31
// 2026-10-31T12:00:00Z
//
// For a date-only value we use the END of that UTC day so
// transactions from that date are included.

const parseSuggestionReferenceDate = (value) => {
  if (!value) {
    return new Date();
  }

  const raw = String(value).trim();

  let date;

  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    date = new Date(`${raw}T23:59:59.999Z`);
  } else {
    date = new Date(raw);
  }

  if (Number.isNaN(date.getTime())) {
    const error = new Error("Invalid reference date.");

    error.statusCode = 422;

    throw error;
  }

  return date;
};

// CALCULATE HISTORY START

const getSuggestionHistoryStart = (referenceDate, lookbackMonths) => {
  const start = new Date(referenceDate);

  start.setUTCMonth(start.getUTCMonth() - lookbackMonths);

  return start;
};

// GET SUGGESTION TRANSACTION HISTORY
//
// This becomes the trusted transaction source for:
//
// - Ongoing Suggestions
// - Python recurring detection
// - future ranking/context
//
// IMPORTANT:
//
// Frontend does NOT provide transaction history.
//
// WalletWise loads canonical Transactions itself.
//
// Only:
// POSTED transactions
//
// within the requested history window are returned.
//
// Default:
// 12 months.
//
// We currently use transactionRepository.findAll() and
// filter here so your existing repository contract stays
// intact.
//
// Later we can optimise this into a DB-filtered repository
// query if transaction history becomes large.

const getSuggestionTransactionHistory = async (
  workspaceId,
  {
    referenceDate = null,

    lookbackMonths = 12,
  } = {},
) => {
  const months = Number(lookbackMonths);

  if (!Number.isInteger(months) || months < 1 || months > 36) {
    const error = new Error(
      "Suggestion history must be between 1 and 36 months.",
    );

    error.statusCode = 422;

    throw error;
  }

  const endDate = parseSuggestionReferenceDate(referenceDate);

  const startDate = getSuggestionHistoryStart(endDate, months);

  const transactions = await transactionRepository.findAll(workspaceId);

  const posted = transactions
    .filter((transaction) => transaction.status === "POSTED")
    .filter((transaction) => {
      const bookedAt = new Date(transaction.bookedAt);

      return bookedAt >= startDate && bookedAt <= endDate;
    })
    .sort(
      (first, second) => new Date(first.bookedAt) - new Date(second.bookedAt),
    );

  return {
    referenceDate: endDate,

    from: startDate,

    to: endDate,

    lookbackMonths: months,

    count: posted.length,

    transactions: posted.map(mapTransaction),
  };
};

// BUILD PYTHON SUGGESTION TRANSACTIONS
//
// The existing Python service currently understands:
//
// {
//   merchant,
//   amount,
//   date
// }
//
// We deliberately give Python only what it needs.
//
// It does NOT receive:
//
// - workspaceId
// - account credentials
// - Budget
// - Goal
// - Debt
// - Planning data
//
// Node remains the orchestration and financial authority.

const getPythonSuggestionTransactions = async (workspaceId, options = {}) => {
  const history = await getSuggestionTransactionHistory(workspaceId, options);

  const transactions = history.transactions
    .map((transaction) => {
      const merchant =
        transaction.merchant?.name ??
        transaction.merchantName ??
        transaction.description ??
        null;

      if (!merchant) {
        return null;
      }

      const amount = Number(transaction.amount);

      if (!Number.isFinite(amount)) {
        return null;
      }

      return {
        merchant,

        amount,

        date: new Date(transaction.bookedAt).toISOString().slice(0, 10),
      };
    })
    .filter(Boolean);

  return {
    referenceDate: history.referenceDate,

    from: history.from,

    to: history.to,

    lookbackMonths: history.lookbackMonths,

    count: transactions.length,

    transactions,
  };
};

// EXPORT SERVICE

const transactionService = {
  createTransaction,

  getTransactions,

  getTransaction,

  updateTransaction,

  deleteTransaction,

  // ====================================================
  // INTELLIGENCE / ONGOING SUGGESTIONS
  // ====================================================

  getSuggestionTransactionHistory,

  getPythonSuggestionTransactions,
};

export default transactionService;
