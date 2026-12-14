import prisma from "../../../config/database.js";

// SPENDABLE ACCOUNTS
//
// These contribute to Remaining.
// Credit cards, loans and investments do not.

const findSpendableAccounts = async (workspaceId) => {
  return prisma.account.findMany({
    where: {
      workspaceId,

      isActive: true,

      accountType: {
        in: ["CURRENT", "SAVINGS", "CASH"],
      },
    },

    select: {
      id: true,
      name: true,
      institution: true,
      accountType: true,
      currency: true,

      balanceSnapshots: {
        orderBy: {
          asOf: "desc",
        },

        take: 1,

        select: {
          id: true,
          amount: true,
          asOf: true,
          basis: true,
        },
      },
    },

    orderBy: {
      name: "asc",
    },
  });
};

// FIND ACCOUNT

const findAccountById = async (workspaceId, accountId) => {
  return prisma.account.findFirst({
    where: {
      id: accountId,
      workspaceId,
    },
  });
};

// CREATE BALANCE SNAPSHOT

const createSnapshot = async (accountId, balanceData) => {
  return prisma.balanceSnapshot.create({
    data: {
      accountId,

      amount: balanceData.amount,

      basis: balanceData.basis,

      asOf: balanceData.asOf ?? new Date(),
    },
  });
};

// EXPORT

const balanceRepository = {
  findSpendableAccounts,
  findAccountById,
  createSnapshot,
};

export default balanceRepository;
