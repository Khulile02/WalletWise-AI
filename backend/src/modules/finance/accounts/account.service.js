import accountRepository from "./account.repository.js";

// FORMAT ACCOUNT BEFORE RETURNING IT TO THE CONTROLLER
const mapAccount = (account) => {
  const latestBalance = account.balanceSnapshots?.[0] ?? null;

  return {
    id: account.id,
    name: account.name,
    institution: account.institution,
    accountType: account.accountType,
    currency: account.currency,
    isActive: account.isActive,

    balance: latestBalance
      ? {
          amount: latestBalance.amount.toString(),
          asOf: latestBalance.asOf,
          basis: latestBalance.basis,
        }
      : null,

    createdAt: account.createdAt,
    updatedAt: account.updatedAt,
  };
};

// CREATE A NEW ACCOUNT
const createAccount = async (workspaceId, accountData) => {
  const account = await accountRepository.create(workspaceId, accountData);

  return mapAccount(account);
};

// GET ALL ACCOUNTS
const getAccounts = async (workspaceId) => {
  const accounts = await accountRepository.findAll(workspaceId);

  return accounts.map(mapAccount);
};

// GET ONE ACCOUNT
const getAccount = async (workspaceId, accountId) => {
  const account = await accountRepository.findById(workspaceId, accountId);

  if (!account) {
    const error = new Error("Account not found.");
    error.statusCode = 404;

    throw error;
  }

  return mapAccount(account);
};

// UPDATE AN ACCOUNT
const updateAccount = async (workspaceId, accountId, accountData) => {
  const account = await accountRepository.update(
    workspaceId,
    accountId,
    accountData,
  );

  if (!account) {
    const error = new Error("Account not found.");
    error.statusCode = 404;

    throw error;
  }

  return mapAccount(account);
};

// ARCHIVE AN ACCOUNT
const archiveAccount = async (workspaceId, accountId) => {
  const account = await accountRepository.archive(workspaceId, accountId);

  if (!account) {
    const error = new Error("Account not found.");
    error.statusCode = 404;

    throw error;
  }

  return mapAccount(account);
};

// ACCOUNT SERVICE
const accountService = {
  createAccount,
  getAccounts,
  getAccount,
  updateAccount,
  archiveAccount,
};

// EXPORT ACCOUNT SERVICE
export default accountService;
