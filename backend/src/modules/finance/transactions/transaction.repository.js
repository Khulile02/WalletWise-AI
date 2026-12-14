import prisma from "../../../config/database.js";

// COMMON RELATIONS
const transactionRelations = {
  account: {
    select: {
      id: true,
      name: true,
      institution: true,
      accountType: true,
      currency: true,
    },
  },

  category: {
    select: {
      id: true,
      name: true,
      description: true,
      categoryType: true,
    },
  },

  merchant: {
    select: {
      id: true,
      name: true,
      normalizedName: true,
      defaultCategoryId: true,
    },
  },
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

// FIND CATEGORY
const findCategoryById = async (workspaceId, categoryId) => {
  return prisma.category.findFirst({
    where: {
      id: categoryId,
      workspaceId,
      isActive: true,
    },
  });
};

// FIND MERCHANT
const findMerchantById = async (workspaceId, merchantId) => {
  return prisma.merchant.findFirst({
    where: {
      id: merchantId,
      workspaceId,
      isActive: true,
    },

    include: {
      defaultCategory: true,
    },
  });
};

// CREATE TRANSACTION
const create = async (transactionData) => {
  return prisma.transaction.create({
    data: {
      accountId: transactionData.accountId,

      categoryId: transactionData.categoryId ?? null,

      merchantId: transactionData.merchantId ?? null,

      amount: transactionData.amount,

      description: transactionData.description,

      merchantName: transactionData.merchantName ?? null,

      direction: transactionData.direction,

      status: transactionData.status,

      bookedAt: transactionData.bookedAt,
    },

    include: transactionRelations,
  });
};

// GET ALL TRANSACTIONS
const findAll = async (workspaceId) => {
  return prisma.transaction.findMany({
    where: {
      account: {
        is: {
          workspaceId,
        },
      },
    },

    include: transactionRelations,

    orderBy: {
      bookedAt: "desc",
    },
  });
};

// GET ONE TRANSACTION
const findById = async (workspaceId, transactionId) => {
  return prisma.transaction.findFirst({
    where: {
      id: transactionId,

      account: {
        is: {
          workspaceId,
        },
      },
    },

    include: transactionRelations,
  });
};

// UPDATE TRANSACTION
const update = async (workspaceId, transactionId, transactionData) => {
  const existingTransaction = await prisma.transaction.findFirst({
    where: {
      id: transactionId,

      account: {
        is: {
          workspaceId,
        },
      },
    },
  });

  if (!existingTransaction) {
    return null;
  }

  return prisma.transaction.update({
    where: {
      id: transactionId,
    },

    data: transactionData,

    include: transactionRelations,
  });
};

// DELETE TRANSACTION
const remove = async (workspaceId, transactionId) => {
  const existingTransaction = await prisma.transaction.findFirst({
    where: {
      id: transactionId,

      account: {
        is: {
          workspaceId,
        },
      },
    },
  });

  if (!existingTransaction) {
    return null;
  }

  return prisma.transaction.delete({
    where: {
      id: transactionId,
    },

    include: transactionRelations,
  });
};

// EXPORT REPOSITORY
const transactionRepository = {
  findAccountById,
  findCategoryById,
  findMerchantById,
  create,
  findAll,
  findById,
  update,
  delete: remove,
};

export default transactionRepository;
