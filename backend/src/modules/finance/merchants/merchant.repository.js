import prisma from "../../../config/database.js";

// NORMALIZE MERCHANT NAME
const normalizeMerchantName = (name) => {
  return name.trim().toLowerCase().replace(/\s+/g, " ");
};

// FIND CATEGORY
const findCategoryById = async (workspaceId, categoryId) => {
  return prisma.category.findFirst({
    where: {
      id: categoryId,
      workspaceId,
    },
  });
};

// FIND MERCHANT BY NORMALIZED NAME
const findByNormalizedName = async (workspaceId, normalizedName) => {
  return prisma.merchant.findFirst({
    where: {
      workspaceId,
      normalizedName,
    },
  });
};

// CREATE MERCHANT
const create = async (workspaceId, merchantData) => {
  const normalizedName = normalizeMerchantName(merchantData.name);

  return prisma.merchant.create({
    data: {
      workspaceId,

      name: merchantData.name,

      normalizedName,

      defaultCategoryId: merchantData.defaultCategoryId ?? null,
    },

    include: {
      defaultCategory: true,
    },
  });
};

// GET ALL MERCHANTS
const findAll = async (workspaceId) => {
  return prisma.merchant.findMany({
    where: {
      workspaceId,
    },

    include: {
      defaultCategory: true,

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

// GET ONE MERCHANT
const findById = async (workspaceId, merchantId) => {
  return prisma.merchant.findFirst({
    where: {
      id: merchantId,
      workspaceId,
    },

    include: {
      defaultCategory: true,

      _count: {
        select: {
          transactions: true,
        },
      },
    },
  });
};

// UPDATE MERCHANT
const update = async (workspaceId, merchantId, merchantData) => {
  const existingMerchant = await prisma.merchant.findFirst({
    where: {
      id: merchantId,
      workspaceId,
    },
  });

  if (!existingMerchant) {
    return null;
  }

  const data = {
    ...merchantData,
  };

  if (merchantData.name) {
    data.normalizedName = normalizeMerchantName(merchantData.name);
  }

  return prisma.merchant.update({
    where: {
      id: merchantId,
    },

    data,

    include: {
      defaultCategory: true,

      _count: {
        select: {
          transactions: true,
        },
      },
    },
  });
};

// ARCHIVE MERCHANT
const archive = async (workspaceId, merchantId) => {
  const existingMerchant = await prisma.merchant.findFirst({
    where: {
      id: merchantId,
      workspaceId,
    },
  });

  if (!existingMerchant) {
    return null;
  }

  return prisma.merchant.update({
    where: {
      id: merchantId,
    },

    data: {
      isActive: false,
    },

    include: {
      defaultCategory: true,

      _count: {
        select: {
          transactions: true,
        },
      },
    },
  });
};

// EXPORT MERCHANT REPOSITORY
const merchantRepository = {
  normalizeMerchantName,
  findCategoryById,
  findByNormalizedName,
  create,
  findAll,
  findById,
  update,
  archive,
};

export default merchantRepository;
