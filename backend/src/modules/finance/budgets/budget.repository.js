import prisma from "../../../config/database.js";

// RELATIONS

const budgetRelations = {
  allocations: {
    include: { category: true },
  },
};

const findCategoriesByIds = async (workspaceId, categoryIds) => {
  return prisma.category.findMany({
    where: {
      id: { in: categoryIds },
      workspaceId,
      isActive: true,
    },
  });
};

// Exact month/version (used on creation).
const findExactPeriod = async (workspaceId, year, month) => {
  return prisma.budget.findFirst({
    where: { workspaceId, year, month },
    include: budgetRelations,
  });
};

// Latest version effective in the requested month.
const findByPeriod = async (workspaceId, year, month) => {
  return prisma.budget.findFirst({
    where: {
      workspaceId,
      OR: [{ year: { lt: year } }, { year, month: { lte: month } }],
    },
    include: budgetRelations,
    orderBy: [{ year: "desc" }, { month: "desc" }],
  });
};

const findAll = async (workspaceId) => {
  return prisma.budget.findMany({
    where: { workspaceId },
    include: budgetRelations,
    orderBy: [{ year: "desc" }, { month: "desc" }],
  });
};

const findById = async (workspaceId, budgetId) => {
  return prisma.budget.findFirst({
    where: { id: budgetId, workspaceId },
    include: budgetRelations,
  });
};

const create = async (workspaceId, budgetData) => {
  return prisma.budget.create({
    data: {
      workspaceId,
      year: budgetData.year,
      month: budgetData.month,
      expectedIncome: budgetData.expectedIncome,
      monthlyLimit: budgetData.monthlyLimit,
      allocations: {
        create: budgetData.allocations.map((allocation) => ({
          categoryId: allocation.categoryId,
          plannedAmount: allocation.plannedAmount,
        })),
      },
    },
    include: budgetRelations,
  });
};

// Correct an existing version. Future changes should create a new version.
const update = async (workspaceId, budgetId, budgetData) => {
  const existing = await prisma.budget.findFirst({
    where: { id: budgetId, workspaceId },
  });
  if (!existing) return null;

  const data = {};
  if (budgetData.expectedIncome !== undefined) {
    data.expectedIncome = budgetData.expectedIncome;
  }
  if (budgetData.monthlyLimit !== undefined) {
    data.monthlyLimit = budgetData.monthlyLimit;
  }
  if (budgetData.allocations !== undefined) {
    data.allocations = {
      deleteMany: {},
      create: budgetData.allocations.map((allocation) => ({
        categoryId: allocation.categoryId,
        plannedAmount: allocation.plannedAmount,
      })),
    };
  }

  return prisma.budget.update({
    where: { id: budgetId },
    data,
    include: budgetRelations,
  });
};

const remove = async (workspaceId, budgetId) => {
  const existing = await prisma.budget.findFirst({
    where: { id: budgetId, workspaceId },
  });
  if (!existing) return null;
  return prisma.budget.delete({ where: { id: budgetId } });
};

const findMonthlyTransactions = async (workspaceId, startDate, endDate) => {
  return prisma.transaction.findMany({
    where: {
      status: "POSTED",
      bookedAt: { gte: startDate, lt: endDate },
      account: { is: { workspaceId } },
    },
    select: {
      id: true,
      amount: true,
      direction: true,
      categoryId: true,
      bookedAt: true,
      description: true,
      category: {
        select: {
          id: true,
          name: true,
          categoryType: true,
        },
      },
    },
  });
};

const budgetRepository = {
  findCategoriesByIds,
  findExactPeriod,
  findByPeriod,
  findAll,
  findById,
  create,
  update,
  delete: remove,
  findMonthlyTransactions,
};

export default budgetRepository;
