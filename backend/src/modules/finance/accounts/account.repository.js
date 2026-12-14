import prisma from "../../../config/database.js";

// CREATE A NEW ACCOUNT
const create = async (workspaceId, accountData) => {
  return prisma.account.create({
    data: {
      workspaceId,

      name: accountData.name,
      institution: accountData.institution ?? null,
      accountType: accountData.accountType,
      currency: accountData.currency,

      balanceSnapshots: {
        create: {
          amount: accountData.openingBalance,
          asOf: accountData.balanceAsOf,
          basis: accountData.balanceBasis,
        },
      },
    },

    include: {
      balanceSnapshots: {
        orderBy: {
          asOf: "desc",
        },
        take: 1,
      },
    },
  });
};

// GET ALL ACCOUNTS FOR A WORKSPACE
const findAll = async (workspaceId) => {
  return prisma.account.findMany({
    where: {
      workspaceId,
    },

    include: {
      balanceSnapshots: {
        orderBy: {
          asOf: "desc",
        },
        take: 1,
      },
    },

    orderBy: {
      createdAt: "desc",
    },
  });
};

// GET ONE ACCOUNT
const findById = async (workspaceId, accountId) => {
  return prisma.account.findFirst({
    where: {
      id: accountId,
      workspaceId,
    },

    include: {
      balanceSnapshots: {
        orderBy: {
          asOf: "desc",
        },
        take: 1,
      },
    },
  });
};

// UPDATE AN ACCOUNT
const update = async (workspaceId, accountId, accountData) => {
  // CHECK THAT THE ACCOUNT BELONGS TO THE WORKSPACE
  const existingAccount = await prisma.account.findFirst({
    where: {
      id: accountId,
      workspaceId,
    },
  });

  if (!existingAccount) {
    return null;
  }

  return prisma.account.update({
    where: {
      id: accountId,
    },

    data: accountData,

    include: {
      balanceSnapshots: {
        orderBy: {
          asOf: "desc",
        },
        take: 1,
      },
    },
  });
};

// ARCHIVE AN ACCOUNT
const archive = async (workspaceId, accountId) => {
  // CHECK THAT THE ACCOUNT BELONGS TO THE WORKSPACE
  const existingAccount = await prisma.account.findFirst({
    where: {
      id: accountId,
      workspaceId,
    },
  });

  if (!existingAccount) {
    return null;
  }

  return prisma.account.update({
    where: {
      id: accountId,
    },

    data: {
      isActive: false,
    },

    include: {
      balanceSnapshots: {
        orderBy: {
          asOf: "desc",
        },
        take: 1,
      },
    },
  });
};

// EXPORT REPOSITORY FUNCTIONS
const accountRepository = {
  create,
  findAll,
  findById,
  update,
  archive,
};

export default accountRepository;
