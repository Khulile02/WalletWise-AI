import balanceRepository from "./balance.repository.js";

// MONEY

const toCents = (value) => {
  return Math.round(Number(value ?? 0) * 100);
};

const formatMoney = (cents) => {
  return (cents / 100).toFixed(2);
};

// GET REMAINING
//
// Remaining = latest known balance from:
// CURRENT + SAVINGS + CASH
//
// Only ZAR accounts are combined because currencies
// must not be added together without FX conversion.

const getRemaining = async (workspaceId) => {
  const accounts = await balanceRepository.findSpendableAccounts(workspaceId);

  const zarAccounts = accounts.filter((account) => account.currency === "ZAR");

  let totalCents = 0;

  let accountsWithBalance = 0;

  const accountBalances = [];

  for (const account of zarAccounts) {
    const latestBalance = account.balanceSnapshots[0] ?? null;

    if (!latestBalance) {
      accountBalances.push({
        accountId: account.id,

        name: account.name,

        institution: account.institution,

        accountType: account.accountType,

        currency: account.currency,

        balance: null,
      });

      continue;
    }

    const balanceCents = toCents(latestBalance.amount);

    totalCents += balanceCents;

    accountsWithBalance += 1;

    accountBalances.push({
      accountId: account.id,

      name: account.name,

      institution: account.institution,

      accountType: account.accountType,

      currency: account.currency,

      balance: {
        amount: formatMoney(balanceCents),

        basis: latestBalance.basis,

        asOf: latestBalance.asOf,
      },
    });
  }

  // ====================================================
  // CONSERVATIVE AS-OF DATE
  //
  // The total is only as current as the oldest latest
  // account balance included in the total.
  // ====================================================

  const balanceDates = accountBalances
    .filter((account) => account.balance?.asOf)
    .map((account) => new Date(account.balance.asOf).getTime());

  const asOf =
    balanceDates.length > 0
      ? new Date(Math.min(...balanceDates)).toISOString()
      : null;

  return {
    label: "Remaining",

    currency: "ZAR",

    amount: accountsWithBalance > 0 ? formatMoney(totalCents) : null,

    hasBalanceData: accountsWithBalance > 0,

    isComplete:
      accountsWithBalance === zarAccounts.length && zarAccounts.length > 0,

    spendableAccountCount: zarAccounts.length,

    accountsWithBalance,

    accountsMissingBalance: zarAccounts.length - accountsWithBalance,

    asOf,

    accounts: accountBalances,
  };
};

// RECORD BALANCE

const recordBalance = async (workspaceId, accountId, balanceData) => {
  const account = await balanceRepository.findAccountById(
    workspaceId,
    accountId,
  );

  if (!account) {
    const error = new Error("Account not found.");

    error.statusCode = 404;

    throw error;
  }

  if (!account.isActive) {
    const error = new Error("Cannot record a balance for an archived account.");

    error.statusCode = 400;

    throw error;
  }

  const snapshot = await balanceRepository.createSnapshot(
    accountId,
    balanceData,
  );

  return {
    id: snapshot.id,

    accountId: snapshot.accountId,

    amount: snapshot.amount.toString(),

    basis: snapshot.basis,

    asOf: snapshot.asOf,

    createdAt: snapshot.createdAt,
  };
};

// EXPORT

const balanceService = {
  getRemaining,
  recordBalance,
};

export default balanceService;
