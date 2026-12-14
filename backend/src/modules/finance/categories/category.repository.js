import prisma from "../../../config/database.js";

// CREATE CATEGORY
const create = async (workspaceId, categoryData) => {
  return prisma.category.create({
    data: {
      workspaceId,
      name: categoryData.name,
      description: categoryData.description ?? null,
      categoryType: categoryData.categoryType,
    },
  });
};

// GET ALL CATEGORIES
const findAll = async (workspaceId) => {
  return prisma.category.findMany({
    where: {
      workspaceId,
    },

    include: {
      _count: {
        select: {
          transactions: true,
        },
      },
    },

    orderBy: {
      name: "asc",
    },
  });
};

// GET ONE CATEGORY
const findById = async (workspaceId, categoryId) => {
  return prisma.category.findFirst({
    where: {
      id: categoryId,
      workspaceId,
    },

    include: {
      _count: {
        select: {
          transactions: true,
        },
      },
    },
  });
};

// FIND CATEGORY BY NAME
const findByName = async (workspaceId, name) => {
  return prisma.category.findFirst({
    where: {
      workspaceId,

      name: {
        equals: name,
        mode: "insensitive",
      },
    },
  });
};

// UPDATE CATEGORY
const update = async (workspaceId, categoryId, categoryData) => {
  const existingCategory = await prisma.category.findFirst({
    where: {
      id: categoryId,
      workspaceId,
    },
  });

  if (!existingCategory) {
    return null;
  }

  return prisma.category.update({
    where: {
      id: categoryId,
    },

    data: categoryData,

    include: {
      _count: {
        select: {
          transactions: true,
        },
      },
    },
  });
};

// ARCHIVE CATEGORY
const archive = async (workspaceId, categoryId) => {
  const existingCategory = await prisma.category.findFirst({
    where: {
      id: categoryId,
      workspaceId,
    },
  });

  if (!existingCategory) {
    return null;
  }

  return prisma.category.update({
    where: {
      id: categoryId,
    },

    data: {
      isActive: false,
    },

    include: {
      _count: {
        select: {
          transactions: true,
        },
      },
    },
  });
};

// EXPORT CATEGORY REPOSITORY
const categoryRepository = {
  create,
  findAll,
  findById,
  findByName,
  update,
  archive,
};

export default categoryRepository;
