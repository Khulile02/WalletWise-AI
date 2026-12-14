import prisma from "../../../config/database.js";

// CREATE

const create = async (workspaceId, billData) => {
  return prisma.bill.create({
    data: {
      workspaceId,

      name: billData.name,

      description: billData.description ?? null,

      categoryId: billData.categoryId ?? null,

      merchantId: billData.merchantId ?? null,

      expectedAmount: billData.expectedAmount,

      amountType: billData.amountType,

      frequency: billData.frequency,

      startDate: billData.startDate,

      endDate: billData.endDate ?? null,

      autoPay: billData.autoPay,

      isActive: billData.isActive,
    },

    include: {
      category: true,
      merchant: true,
    },
  });
};

// FIND ALL

const findAll = async (workspaceId) => {
  return prisma.bill.findMany({
    where: {
      workspaceId,
    },

    include: {
      category: true,
      merchant: true,
    },

    orderBy: [
      {
        isActive: "desc",
      },

      {
        name: "asc",
      },
    ],
  });
};

// FIND ACTIVE

const findActive = async (workspaceId) => {
  return prisma.bill.findMany({
    where: {
      workspaceId,
      isActive: true,
    },

    include: {
      category: true,
      merchant: true,
    },

    orderBy: {
      name: "asc",
    },
  });
};

// FIND BY ID

const findById = async (workspaceId, billId) => {
  return prisma.bill.findFirst({
    where: {
      id: billId,

      workspaceId,
    },

    include: {
      category: true,
      merchant: true,
    },
  });
};

// CATEGORY

const findCategoryById = async (workspaceId, categoryId) => {
  return prisma.category.findFirst({
    where: {
      id: categoryId,

      workspaceId,

      isActive: true,
    },
  });
};

// MERCHANT

const findMerchantById = async (workspaceId, merchantId) => {
  return prisma.merchant.findFirst({
    where: {
      id: merchantId,

      workspaceId,

      isActive: true,
    },
  });
};

// POSTED MONTHLY OUTFLOWS
//
// Used to determine whether a scheduled bill appears
// to have already been paid.
//
// IMPORTANT:
// This does NOT modify transactions.
// It only supplies trusted POSTED transaction evidence
// to the Bill service.

const findPostedOutflowsForMonth = async (workspaceId, year, month) => {
  const startDate = new Date(Date.UTC(year, month - 1, 1));

  const nextMonth = new Date(Date.UTC(year, month, 1));

  return prisma.transaction.findMany({
    where: {
      status: "POSTED",

      direction: "OUTFLOW",

      bookedAt: {
        gte: startDate,

        lt: nextMonth,
      },

      account: {
        is: {
          workspaceId,
        },
      },
    },

    select: {
      id: true,

      amount: true,

      bookedAt: true,

      description: true,

      merchantId: true,

      merchantName: true,

      categoryId: true,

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

// UPDATE

const update = async (workspaceId, billId, billData) => {
  const existing = await findById(workspaceId, billId);

  if (!existing) {
    return null;
  }

  return prisma.bill.update({
    where: {
      id: billId,
    },

    data: billData,

    include: {
      category: true,
      merchant: true,
    },
  });
};

// ACTIVE STATE

const setActive = async (workspaceId, billId, isActive) => {
  const existing = await findById(workspaceId, billId);

  if (!existing) {
    return null;
  }

  return prisma.bill.update({
    where: {
      id: billId,
    },

    data: {
      isActive,
    },

    include: {
      category: true,
      merchant: true,
    },
  });
};

// ARCHIVE

const archive = async (workspaceId, billId) => {
  return setActive(workspaceId, billId, false);
};

// EXPORT

const billRepository = {
  create,
  findAll,
  findActive,
  findById,
  findCategoryById,
  findMerchantById,
  findPostedOutflowsForMonth,
  update,
  setActive,
  archive,
};

export default billRepository;
