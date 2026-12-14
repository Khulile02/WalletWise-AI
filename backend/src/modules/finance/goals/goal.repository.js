import prisma from "../../../config/database.js";

// CREATE GOAL
const create = async (workspaceId, goalData) => {
  return prisma.goal.create({
    data: {
      workspaceId,

      name: goalData.name,

      description: goalData.description ?? null,

      targetAmount: goalData.targetAmount,

      currentAmount: goalData.currentAmount,

      targetDate: goalData.targetDate,

      priority: goalData.priority,

      isActive: goalData.isActive,
    },
  });
};

// GET ALL GOALS
const findAll = async (workspaceId) => {
  return prisma.goal.findMany({
    where: {
      workspaceId,
    },

    orderBy: {
      targetDate: "asc",
    },
  });
};

// GET ACTIVE GOALS
const findActive = async (workspaceId) => {
  return prisma.goal.findMany({
    where: {
      workspaceId,
      isActive: true,
    },

    orderBy: {
      targetDate: "asc",
    },
  });
};

// GET ONE GOAL
const findById = async (workspaceId, goalId) => {
  return prisma.goal.findFirst({
    where: {
      id: goalId,
      workspaceId,
    },
  });
};

// UPDATE GOAL
const update = async (workspaceId, goalId, goalData) => {
  const existingGoal = await prisma.goal.findFirst({
    where: {
      id: goalId,
      workspaceId,
    },
  });

  if (!existingGoal) {
    return null;
  }

  return prisma.goal.update({
    where: {
      id: goalId,
    },

    data: goalData,
  });
};

// DELETE GOAL
const remove = async (workspaceId, goalId) => {
  const existingGoal = await prisma.goal.findFirst({
    where: {
      id: goalId,
      workspaceId,
    },
  });

  if (!existingGoal) {
    return null;
  }

  return prisma.goal.delete({
    where: {
      id: goalId,
    },
  });
};

// EXPORT
const goalRepository = {
  create,
  findAll,
  findActive,
  findById,
  update,
  delete: remove,
};

export default goalRepository;
