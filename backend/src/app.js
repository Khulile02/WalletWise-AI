import express from "express";
import cors from "cors";
import helmet from "helmet";

import apiRoutes from "./routes/index.js";

import requestLogger from "./middleware/requestLogger.js";
import apiRateLimiter from "./middleware/rateLimiter.js";
import notFound from "./middleware/notFound.js";
import errorHandler from "./middleware/errorHandler.js";

// APP

const app = express();

// TRUST PROXY
//
// In local development this normally remains disabled.
//
// In production, if WalletWise runs behind a trusted
// reverse proxy/load balancer, set:
//
// TRUST_PROXY=1
//
// This allows Express req.ip to reflect the real client
// address.
//
// Do not enable this blindly on an untrusted network.

const trustProxy = String(process.env.TRUST_PROXY ?? "")
  .trim()
  .toLowerCase();

if (trustProxy === "1" || trustProxy === "true") {
  app.set("trust proxy", 1);
}

// SECURITY HEADERS

app.use(helmet());

// CORS
//
// Frontend origins may be configured with:
//
// CORS_ORIGINS=http://localhost:5173
//
// Multiple origins:
//
// CORS_ORIGINS=http://localhost:5173,https://app.walletwise.example

const configuredCorsOrigins = String(
  process.env.CORS_ORIGINS ?? "http://localhost:5173",
)
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

app.use(
  cors({
    origin: (origin, callback) => {
      // Non-browser requests such as Postman may not
      // include an Origin header.
      if (!origin) {
        return callback(null, true);
      }

      if (configuredCorsOrigins.includes(origin)) {
        return callback(null, true);
      }

      const error = new Error("Origin is not allowed by CORS.");

      error.statusCode = 403;

      error.code = "CORS_ORIGIN_DENIED";

      return callback(error);
    },

    credentials: true,

    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],

    allowedHeaders: ["Content-Type", "Authorization", "X-Workspace-Id"],

    exposedHeaders: [
      "X-Request-Id",
      "RateLimit-Limit",
      "RateLimit-Remaining",
      "RateLimit-Reset",
      "Retry-After",
    ],
  }),
);

// REQUEST LOGGER
//
// Put this before routes so every request receives a
// request ID and is logged on completion.

app.use(requestLogger);

// BODY PARSING
//
// Limit request size to reduce accidental or malicious
// oversized JSON payloads.
//
// Import/file-upload routes should use their own upload
// middleware and limits rather than increasing this
// globally.

app.use(
  express.json({
    limit: process.env.JSON_BODY_LIMIT ?? "1mb",
  }),
);

app.use(
  express.urlencoded({
    extended: false,

    limit: process.env.URLENCODED_BODY_LIMIT ?? "100kb",
  }),
);

// GENERAL API RATE LIMIT
//
// Route-specific limiters remain stricter for:
//
// - authentication
// - refresh
// - MFA
// - audit
// - sensitive security operations

app.use("/api/v1", apiRateLimiter);

// HEALTH CHECK
//
// Health check confirms that the API process is alive.
//
// It intentionally does not expose:
//
// - secrets
// - database credentials
// - environment values
// - internal infrastructure details

app.get("/api/v1/health", (req, res) => {
  res.status(200).json({
    success: true,

    status: "OK",

    application: "WalletWise API",

    timestamp: new Date().toISOString(),

    requestId: req.requestId ?? null,
  });
});

// MAIN API ROUTES

app.use("/api/v1", apiRoutes);

// ROUTE NOT FOUND
//
// Must come AFTER all application routes.

app.use(notFound);

// GLOBAL ERROR HANDLER
//
// Must always be the final middleware.

app.use(errorHandler);

// EXPORT

export default app;
