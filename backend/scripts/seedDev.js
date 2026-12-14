import "dotenv/config";

import prisma from "../src/config/database.js";

// CREATE DEVELOPMENT USER AND WORKSPACE
const seedDevelopmentData = async () => {
  try {
    // CREATE OR FIND DEVELOPMENT USER
    const user = await prisma.user.upsert({
      where: {
        email: "dev@walletwise.local",
      },

      update: {},

      create: {
        email: "dev@walletwise.local",
        firstName: "WalletWise",
        lastName: "Developer",
      },
    });

    // CHECK IF THIS USER ALREADY HAS A WORKSPACE
    let membership = await prisma.workspaceMember.findFirst({
      where: {
        userId: user.id,
      },

      include: {
        workspace: true,
      },
    });

    // CREATE WORKSPACE IF NONE EXISTS
    if (!membership) {
      const workspace = await prisma.workspace.create({
        data: {
          name: "Personal Workspace",
          currency: "ZAR",
          timezone: "Africa/Johannesburg",

          memberships: {
            create: {
              userId: user.id,
              role: "OWNER",
            },
          },
        },
      });

      membership = {
        workspace,
      };
    }

    console.log("");
    console.log("Development setup created successfully.");
    console.log(`User ID: ${user.id}`);
    console.log(`Workspace ID: ${membership.workspace.id}`);
    console.log("");
    console.log("Add this to backend/.env:");
    console.log(`DEV_WORKSPACE_ID="${membership.workspace.id}"`);
  } catch (error) {
    console.error("Failed to create development data:");
    console.error(error);
  } finally {
    await prisma.$disconnect();
  }
};

seedDevelopmentData();
