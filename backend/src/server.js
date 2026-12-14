import "dotenv/config";

import app from "./app.js";
import prisma from "./config/database.js";

// PORT

const parsePort = (value, fallback = 5000) => {
  const parsed = Number.parseInt(String(value ?? ""), 10);

  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65535) {
    return fallback;
  }

  return parsed;
};

const PORT = parsePort(process.env.PORT, 5000);

// SERVER STATE

let httpServer = null;

let shuttingDown = false;

// START SERVER

const startServer = async () => {
  try {
    await prisma.$connect();

    console.info("Connected to PostgreSQL");

    httpServer = app.listen(PORT, () => {
      console.info(`WalletWise API running on port ${PORT}`);
    });

    // =================================================
    // SERVER ERROR
    // =================================================

    httpServer.on("error", async (error) => {
      console.error("WalletWise HTTP server error", error);

      await shutdown({
        reason: "HTTP_SERVER_ERROR",

        exitCode: 1,
      });
    });
  } catch (error) {
    console.error("Failed to start WalletWise API");

    console.error(error);

    try {
      await prisma.$disconnect();
    } catch {
      // Ignore disconnect failures during failed startup.
    }

    process.exitCode = 1;
  }
};

// GRACEFUL SHUTDOWN
//
// Stops accepting new requests, waits for existing HTTP
// connections to close, then disconnects Prisma.

const shutdown = async ({ reason = "SHUTDOWN", exitCode = 0 } = {}) => {
  if (shuttingDown) {
    return;
  }

  shuttingDown = true;

  console.info(`WalletWise shutdown started: ${reason}`);

  const closeHttpServer = () =>
    new Promise((resolve) => {
      if (!httpServer) {
        resolve();

        return;
      }

      httpServer.close(() => {
        resolve();
      });
    });

  try {
    await closeHttpServer();
  } catch (error) {
    console.error("Failed to close HTTP server cleanly", error);

    exitCode = 1;
  }

  try {
    await prisma.$disconnect();

    console.info("Disconnected from PostgreSQL");
  } catch (error) {
    console.error("Failed to disconnect from PostgreSQL", error);

    exitCode = 1;
  }

  process.exitCode = exitCode;
};

// PROCESS SIGNALS

process.once("SIGTERM", () => {
  void shutdown({
    reason: "SIGTERM",
  });
});

process.once("SIGINT", () => {
  void shutdown({
    reason: "SIGINT",
  });
});

// UNHANDLED FAILURES
//
// These indicate unexpected application-level failures.
//
// Begin graceful shutdown rather than continuing in an
// unknown process state.

process.on("unhandledRejection", (reason) => {
  console.error("Unhandled promise rejection", reason);

  void shutdown({
    reason: "UNHANDLED_REJECTION",

    exitCode: 1,
  });
});

process.on("uncaughtException", (error) => {
  console.error("Uncaught exception", error);

  void shutdown({
    reason: "UNCAUGHT_EXCEPTION",

    exitCode: 1,
  });
});

// BOOT

void startServer();
