import "dotenv/config";

import prisma from "../src/config/database.js";

const workspaceId = process.env.DEV_WORKSPACE_ID;

if (!workspaceId) {
  throw new Error("DEV_WORKSPACE_ID is required.");
}

const run = async () => {
  console.log("Resetting WalletWise import data...");

  console.log("Workspace:", workspaceId);

  // ====================================================
  // FIND WORKSPACE ACCOUNTS
  // ====================================================

  const accounts = await prisma.account.findMany({
    where: {
      workspaceId,
    },

    select: {
      id: true,
      name: true,
    },
  });

  const accountIds = accounts.map((account) => account.id);

  console.log("Accounts:", accounts);

  // ====================================================
  // DELETE IMPORT BATCHES
  //
  // ImportRows are deleted automatically because
  // ImportBatch → ImportRow uses onDelete: Cascade.
  // ====================================================

  const deletedImports = await prisma.importBatch.deleteMany({
    where: {
      workspaceId,
    },
  });

  // ====================================================
  // DELETE CANONICAL TRANSACTIONS
  // ====================================================

  const deletedTransactions = await prisma.transaction.deleteMany({
    where: {
      accountId: {
        in: accountIds,
      },
    },
  });

  console.log("Reset complete:");

  console.log({
    deletedImportBatches: deletedImports.count,

    deletedTransactions: deletedTransactions.count,
  });
};

run()
  .catch((error) => {
    console.error("RESET FAILED:");

    console.error(error);

    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
