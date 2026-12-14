import prisma from "../../../config/database.js";

// CREATE

const create = async (workspaceId, factorData) => {
  return prisma.externalFactor.create({
    data: {
      workspaceId,

      type: factorData.type,

      year: factorData.year,

      month: factorData.month,

      changePercentage: factorData.changePercentage,

      source: factorData.source,

      note: factorData.note ?? null,

      isActive: factorData.isActive,
    },
  });
};

// EXACT FACTOR

const findExact = async (workspaceId, type, year, month) => {
  return prisma.externalFactor.findFirst({
    where: {
      workspaceId,
      type,
      year,
      month,
    },
  });
};

// FIND ALL

const findAll = async (workspaceId) => {
  return prisma.externalFactor.findMany({
    where: {
      workspaceId,
    },

    orderBy: [
      {
        year: "desc",
      },

      {
        month: "desc",
      },

      {
        type: "asc",
      },
    ],
  });
};

// FIND BY PERIOD

const findByPeriod = async (workspaceId, year, month) => {
  return prisma.externalFactor.findMany({
    where: {
      workspaceId,
      year,
      month,
      isActive: true,
    },

    orderBy: {
      type: "asc",
    },
  });
};

// FIND ONE

const findById = async (workspaceId, factorId) => {
  return prisma.externalFactor.findFirst({
    where: {
      id: factorId,

      workspaceId,
    },
  });
};

// UPDATE

const update = async (workspaceId, factorId, factorData) => {
  const existing = await findById(workspaceId, factorId);

  if (!existing) {
    return null;
  }

  return prisma.externalFactor.update({
    where: {
      id: factorId,
    },

    data: factorData,
  });
};

// ARCHIVE

const archive = async (workspaceId, factorId) => {
  const existing = await findById(workspaceId, factorId);

  if (!existing) {
    return null;
  }

  return prisma.externalFactor.update({
    where: {
      id: factorId,
    },

    data: {
      isActive: false,
    },
  });
};

// EXPORT

const externalFactorRepository = {
  create,
  findExact,
  findAll,
  findByPeriod,
  findById,
  update,
  archive,
};

export default externalFactorRepository;
