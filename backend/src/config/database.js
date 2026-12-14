import "dotenv/config";

import { PrismaPg } from "@prisma/adapter-pg";

import { PrismaClient } from "../generated/prisma/client.ts";

// DATABASE CONFIGURATION

const getDatabaseUrl = () => {
  const connectionString = String(process.env.DATABASE_URL ?? "").trim();

  if (!connectionString) {
    const error = new Error("DATABASE_URL is not configured.");

    error.code = "DATABASE_CONFIGURATION_ERROR";

    throw error;
  }

  // ====================================================
  // BASIC URL VALIDATION
  //
  // Never include the actual DATABASE_URL in an error
  // message because it normally contains credentials.
  // ====================================================

  let parsedUrl;

  try {
    parsedUrl = new URL(connectionString);
  } catch {
    const error = new Error("DATABASE_URL is invalid.");

    error.code = "DATABASE_CONFIGURATION_ERROR";

    throw error;
  }

  const protocol = parsedUrl.protocol.toLowerCase();

  if (protocol !== "postgresql:" && protocol !== "postgres:") {
    const error = new Error("DATABASE_URL must use PostgreSQL.");

    error.code = "DATABASE_CONFIGURATION_ERROR";

    throw error;
  }

  return connectionString;
};

// CONNECTION STRING

const connectionString = getDatabaseUrl();

// PRISMA POSTGRES ADAPTER

const adapter = new PrismaPg({
  connectionString,
});

// PRISMA CLIENT
//
// Database connection lifecycle is handled by:
//
// server.js
//
// startup:
// prisma.$connect()
//
// shutdown:
// prisma.$disconnect()

const prisma = new PrismaClient({
  adapter,
});

// EXPORT

export default prisma;
