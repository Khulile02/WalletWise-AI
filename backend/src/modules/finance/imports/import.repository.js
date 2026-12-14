import prisma from "../../../config/database.js";

// FIND ACCOUNT

const findAccountById = async (workspaceId, accountId) => {
  return prisma.account.findFirst({
    where: {
      id: accountId,

      workspaceId,

      isActive: true,
    },

    select: {
      id: true,

      workspaceId: true,

      name: true,

      institution: true,

      accountType: true,

      currency: true,

      isActive: true,
    },
  });
};

// EXPORT

const importRepository = {
  findAccountById,
};

export default importRepository;
