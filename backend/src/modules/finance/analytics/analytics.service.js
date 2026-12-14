import analyticsRepository from "./analytics.repository.js";

// MONEY HELPERS

// CONVERT MONEY TO CENTS
const toCents = (amount) => {
  return Math.round(Number(amount) * 100);
};

// FORMAT CENTS
const formatMoney = (cents) => {
  return (cents / 100).toFixed(2);
};

// FILTER HELPERS

// BUILD DATE FILTERS
const buildFilters = (query) => {
  const filters = {};

  if (query.accountId) {
    filters.accountId = query.accountId;
  }

  if (query.from) {
    filters.startDate = new Date(`${query.from}T00:00:00.000Z`);
  }

  if (query.to) {
    filters.endDate = new Date(`${query.to}T23:59:59.999Z`);
  }

  return filters;
};

// VALIDATE ACCOUNT
const validateAccount = async (workspaceId, accountId) => {
  if (!accountId) {
    return;
  }

  const account = await analyticsRepository.findAccountById(
    workspaceId,
    accountId,
  );

  if (!account) {
    const error = new Error("Account not found.");

    error.statusCode = 404;

    throw error;
  }
};

// GET TRANSACTIONS
const getFilteredTransactions = async (workspaceId, query) => {
  await validateAccount(workspaceId, query.accountId);

  const filters = buildFilters(query);

  return analyticsRepository.findTransactions(workspaceId, filters);
};

// SUMMARY

const getSummary = async (workspaceId, query) => {
  const transactions = await getFilteredTransactions(workspaceId, query);

  let incomeCents = 0;
  let spendingCents = 0;

  for (const transaction of transactions) {
    const amount = toCents(transaction.amount);

    if (transaction.direction === "INFLOW") {
      incomeCents += amount;
    }

    if (transaction.direction === "OUTFLOW") {
      spendingCents += amount;
    }
  }

  const netCashFlowCents = incomeCents - spendingCents;

  return {
    totalIncome: formatMoney(incomeCents),

    totalSpending: formatMoney(spendingCents),

    netCashFlow: formatMoney(netCashFlowCents),

    transactionCount: transactions.length,
  };
};

// CATEGORY BREAKDOWN

const getCategoryBreakdown = async (workspaceId, query) => {
  const transactions = await getFilteredTransactions(workspaceId, query);

  const categories = new Map();

  let totalSpendingCents = 0;

  for (const transaction of transactions) {
    // ONLY EXPENSES
    if (transaction.direction !== "OUTFLOW") {
      continue;
    }

    const amount = toCents(transaction.amount);

    totalSpendingCents += amount;

    const key = transaction.category?.id ?? "uncategorized";

    const name = transaction.category?.name ?? "Uncategorized";

    if (!categories.has(key)) {
      categories.set(key, {
        categoryId: transaction.category?.id ?? null,

        category: name,

        amountCents: 0,

        transactionCount: 0,
      });
    }

    const category = categories.get(key);

    category.amountCents += amount;

    category.transactionCount += 1;
  }

  return [...categories.values()]
    .map((category) => ({
      categoryId: category.categoryId,

      category: category.category,

      amount: formatMoney(category.amountCents),

      transactionCount: category.transactionCount,

      percentage:
        totalSpendingCents > 0
          ? Number(
              ((category.amountCents / totalSpendingCents) * 100).toFixed(2),
            )
          : 0,
    }))
    .sort((a, b) => Number(b.amount) - Number(a.amount));
};

// MERCHANT HELPERS

const getMerchantIdentity = (transaction) => {
  // 1. BEST SOURCE:
  // Merchant table relation.
  if (transaction.merchant?.id && transaction.merchant?.name) {
    return {
      key: `id:${transaction.merchant.id}`,

      merchantId: transaction.merchant.id,

      merchant: transaction.merchant.name,
    };
  }

  // 2. FALLBACK:
  // Recognised merchant name stored directly
  // on the Transaction.
  //
  // This covers rule/user recognised merchants
  // such as McDonald's, Nando's and PAYFAST
  // even when no Merchant relation exists.
  const storedMerchantName = transaction.merchantName?.trim();

  if (storedMerchantName) {
    return {
      key: `name:${storedMerchantName.toLowerCase()}`,

      merchantId: null,

      merchant: storedMerchantName,
    };
  }

  // 3. TRUE UNKNOWN
  return {
    key: "unknown",

    merchantId: null,

    merchant: "Unknown Merchant",
  };
};

// MERCHANT BREAKDOWN

const getMerchantBreakdown = async (workspaceId, query) => {
  const transactions = await getFilteredTransactions(workspaceId, query);

  const merchants = new Map();

  for (const transaction of transactions) {
    // ONLY SPENDING
    if (transaction.direction !== "OUTFLOW") {
      continue;
    }

    const identity = getMerchantIdentity(transaction);

    if (!merchants.has(identity.key)) {
      merchants.set(identity.key, {
        merchantId: identity.merchantId,

        merchant: identity.merchant,

        amountCents: 0,

        transactionCount: 0,
      });
    }

    const merchant = merchants.get(identity.key);

    merchant.amountCents += toCents(transaction.amount);

    merchant.transactionCount += 1;
  }

  return [...merchants.values()]
    .map((merchant) => ({
      merchantId: merchant.merchantId,

      merchant: merchant.merchant,

      amount: formatMoney(merchant.amountCents),

      transactionCount: merchant.transactionCount,
    }))
    .sort((a, b) => Number(b.amount) - Number(a.amount));
};

// MONTHLY TREND

const getMonthlyTrend = async (workspaceId, query) => {
  const transactions = await getFilteredTransactions(workspaceId, query);

  const months = new Map();

  for (const transaction of transactions) {
    const month = transaction.bookedAt.toISOString().slice(0, 7);

    if (!months.has(month)) {
      months.set(month, {
        month,

        incomeCents: 0,

        spendingCents: 0,

        transactionCount: 0,
      });
    }

    const entry = months.get(month);

    const amount = toCents(transaction.amount);

    if (transaction.direction === "INFLOW") {
      entry.incomeCents += amount;
    }

    if (transaction.direction === "OUTFLOW") {
      entry.spendingCents += amount;
    }

    entry.transactionCount += 1;
  }

  return [...months.values()]
    .sort((a, b) => a.month.localeCompare(b.month))
    .map((month) => ({
      month: month.month,

      income: formatMoney(month.incomeCents),

      spending: formatMoney(month.spendingCents),

      netCashFlow: formatMoney(month.incomeCents - month.spendingCents),

      transactionCount: month.transactionCount,
    }));
};

// EXPORT SERVICE

const analyticsService = {
  getSummary,
  getCategoryBreakdown,
  getMerchantBreakdown,
  getMonthlyTrend,
};

export default analyticsService;
