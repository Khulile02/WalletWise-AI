import prisma from "../../../config/database.js";

// CREATE

const create = async (workspaceId, debtData) => {
  return prisma.debt.create({
    data: {
      workspaceId,

      name: debtData.name,

      description: debtData.description ?? null,

      debtType: debtData.debtType,

      originalBalance: debtData.originalBalance ?? null,

      currentBalance: debtData.currentBalance,

      interestRate: debtData.interestRate ?? null,

      minimumPayment: debtData.minimumPayment,

      plannedMonthlyPayment: debtData.plannedMonthlyPayment,

      dueDay: debtData.dueDay ?? null,

      startDate: debtData.startDate ?? null,

      targetPayoffDate: debtData.targetPayoffDate ?? null,

      priority: debtData.priority,

      isActive: debtData.isActive,
    },
  });
};

// FIND ALL

const findAll = async (workspaceId) => {
  return prisma.debt.findMany({
    where: {
      workspaceId,
    },

    orderBy: [
      {
        isActive: "desc",
      },

      {
        priority: "desc",
      },

      {
        currentBalance: "desc",
      },
    ],
  });
};

// FIND ACTIVE

const findActive = async (workspaceId) => {
  return prisma.debt.findMany({
    where: {
      workspaceId,
      isActive: true,
    },

    orderBy: [
      {
        priority: "desc",
      },

      {
        currentBalance: "desc",
      },
    ],
  });
};

// FIND BY ID

const findById = async (workspaceId, debtId) => {
  return prisma.debt.findFirst({
    where: {
      id: debtId,

      workspaceId,
    },
  });
};

// UPDATE

const update = async (workspaceId, debtId, debtData) => {
  const existing = await findById(workspaceId, debtId);

  if (!existing) {
    return null;
  }

  return prisma.debt.update({
    where: {
      id: debtId,
    },

    data: debtData,
  });
};

// SET ACTIVE

const setActive = async (workspaceId, debtId, isActive) => {
  const existing = await findById(workspaceId, debtId);

  if (!existing) {
    return null;
  }

  return prisma.debt.update({
    where: {
      id: debtId,
    },

    data: {
      isActive,
    },
  });
};

// ARCHIVE
//
// We do not physically delete financial history.

const archive = async (workspaceId, debtId) => {
  const existing = await findById(workspaceId, debtId);

  if (!existing) {
    return null;
  }

  return prisma.debt.update({
    where: {
      id: debtId,
    },

    data: {
      isActive: false,
    },
  });
};

// EXPORT

const debtRepository = {
  create,
  findAll,
  findActive,
  findById,
  update,
  setActive,
  archive,
};

export default debtRepository;
