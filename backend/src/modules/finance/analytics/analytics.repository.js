import prisma from "../../../config/database.js";

// FIND ACCOUNT
const findAccountById = async (workspaceId, accountId) => {
  return prisma.account.findFirst({
    where: {
      id: accountId,
      workspaceId,
      isActive: true,
    },
  });
};

// GET TRANSACTIONS FOR ANALYTICS
const findTransactions = async (workspaceId, filters = {}) => {
  const where = {
    status: "POSTED",

    account: {
      is: {
        workspaceId,
      },
    },
  };

  // FILTER BY ACCOUNT
  if (filters.accountId) {
    where.accountId = filters.accountId;
  }

  // FILTER BY DATE
  if (filters.startDate || filters.endDate) {
    where.bookedAt = {};

    if (filters.startDate) {
      where.bookedAt.gte = filters.startDate;
    }

    if (filters.endDate) {
      where.bookedAt.lte = filters.endDate;
    }
  }

  return prisma.transaction.findMany({
    where,

    select: {
      id: true,
      amount: true,
      direction: true,
      bookedAt: true,
      description: true,

      // IMPORTANT:
      // Some transactions have a recognised merchant name
      // without a Merchant database relation.
      merchantName: true,

      account: {
        select: {
          id: true,
          name: true,
          currency: true,
        },
      },

      category: {
        select: {
          id: true,
          name: true,
          categoryType: true,
        },
      },

      merchant: {
        select: {
          id: true,
          name: true,
        },
      },
    },

    orderBy: {
      bookedAt: "asc",
    },
  });
};

// EXPORT REPOSITORY
const analyticsRepository = {
  findAccountById,
  findTransactions,
};

export default analyticsRepository;
