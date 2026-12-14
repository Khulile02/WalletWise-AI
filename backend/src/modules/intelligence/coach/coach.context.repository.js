import prisma from "../../../config/database.js";

// REFERENCE NAMES
//
// Very small lookup used only to understand whether the
// user mentioned:
//
// - a category
// - merchant
// - bill
// - goal
// - debt
// - account
//
// IDs are not sent to Groq.

const findEntityNames = async (workspaceId) => {
  const [categories, merchants, bills, goals, debts, accounts] =
    await Promise.all([
      prisma.category.findMany({
        where: {
          workspaceId,
        },

        select: {
          name: true,
        },
      }),

      prisma.merchant.findMany({
        where: {
          workspaceId,
        },

        select: {
          name: true,
        },
      }),

      prisma.bill.findMany({
        where: {
          workspaceId,
        },

        select: {
          name: true,
        },
      }),

      prisma.goal.findMany({
        where: {
          workspaceId,
        },

        select: {
          name: true,
        },
      }),

      prisma.debt.findMany({
        where: {
          workspaceId,
        },

        select: {
          name: true,
        },
      }),

      prisma.account.findMany({
        where: {
          workspaceId,
        },

        select: {
          name: true,
        },
      }),
    ]);

  return {
    categories: categories.map((item) => item.name),

    merchants: merchants.map((item) => item.name),

    bills: bills.map((item) => item.name),

    goals: goals.map((item) => item.name),

    debts: debts.map((item) => item.name),

    accounts: accounts.map((item) => item.name),
  };
};

// TRANSACTIONS

const findTransactions = async (
  workspaceId,
  { startDate, endDate, limit = 40 } = {},
) => {
  const where = {
    status: "POSTED",

    account: {
      is: {
        workspaceId,
      },
    },
  };

  if (startDate || endDate) {
    where.bookedAt = {};

    if (startDate) {
      where.bookedAt.gte = startDate;
    }

    if (endDate) {
      where.bookedAt.lt = endDate;
    }
  }

  return prisma.transaction.findMany({
    where,

    select: {
      amount: true,

      direction: true,

      bookedAt: true,

      description: true,

      merchantName: true,

      account: {
        select: {
          name: true,

          currency: true,
        },
      },

      category: {
        select: {
          name: true,
        },
      },

      merchant: {
        select: {
          name: true,
        },
      },
    },

    orderBy: {
      bookedAt: "desc",
    },

    take: Math.min(Math.max(Number(limit) || 40, 1), 100),
  });
};

// ACCOUNTS + LATEST BALANCE

const findAccounts = async (workspaceId) => {
  return prisma.account.findMany({
    where: {
      workspaceId,
      isActive: true,
    },

    select: {
      name: true,

      institution: true,

      accountType: true,

      currency: true,

      balanceSnapshots: {
        select: {
          amount: true,

          basis: true,

          asOf: true,
        },

        orderBy: {
          asOf: "desc",
        },

        take: 1,
      },
    },

    orderBy: {
      name: "asc",
    },
  });
};

// EXPORT

const coachContextRepository = {
  findEntityNames,
  findTransactions,
  findAccounts,
};

export default coachContextRepository;
