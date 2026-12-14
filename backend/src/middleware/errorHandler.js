import { ZodError } from "zod";

// WALLETWISE ERROR HANDLER
//
// Final Express error boundary.
//
// Maintains backward compatibility with the existing API:
//
// {
//   success: false,
//   message: "..."
// }
//
// while also providing the newer structured shape:
//
// {
//   error: {
//     code: "...",
//     message: "..."
//   }
// }

// ENVIRONMENT

const isProduction = () => {
  return process.env.NODE_ENV === "production";
};

// STATUS CODE

const normalizeStatusCode = (value, fallback = 500) => {
  const statusCode = Number(value);

  if (!Number.isInteger(statusCode) || statusCode < 400 || statusCode > 599) {
    return fallback;
  }

  return statusCode;
};

// ERROR CODE

const normalizeErrorCode = (value, fallback = "INTERNAL_SERVER_ERROR") => {
  if (typeof value !== "string") {
    return fallback;
  }

  const normalized = value.trim().toUpperCase().slice(0, 100);

  return normalized || fallback;
};

// INVALID JSON

const isJsonParseError = (error) => {
  return Boolean(
    error instanceof SyntaxError && error?.status === 400 && "body" in error,
  );
};

// ZOD

const mapZodError = (error) => {
  if (!(error instanceof ZodError)) {
    return null;
  }

  return {
    statusCode: 400,

    code: "VALIDATION_ERROR",

    message: "Validation failed.",

    details: error.issues.map((issue) => ({
      path: Array.isArray(issue.path) ? issue.path.join(".") : null,

      message: issue.message,
    })),
  };
};

// PRISMA

const mapPrismaError = (error) => {
  if (!error?.code || typeof error.code !== "string") {
    return null;
  }

  switch (error.code) {
    case "P2002":
      return {
        statusCode: 409,

        code: "RESOURCE_CONFLICT",

        message: "A resource with these details already exists.",

        details: null,
      };

    case "P2025":
      return {
        statusCode: 404,

        code: "RESOURCE_NOT_FOUND",

        message: "The requested resource was not found.",

        details: null,
      };

    case "P2003":
      return {
        statusCode: 409,

        code: "RESOURCE_RELATION_CONFLICT",

        message:
          "The requested operation conflicts with an existing related resource.",

        details: null,
      };

    default:
      return null;
  }
};

// NORMALIZE ERROR

const normalizeError = (error) => {
  // ----------------------------------------------------
  // ZOD VALIDATION
  // ----------------------------------------------------

  const zodError = mapZodError(error);

  if (zodError) {
    return zodError;
  }

  // ----------------------------------------------------
  // INVALID JSON
  // ----------------------------------------------------

  if (isJsonParseError(error)) {
    return {
      statusCode: 400,

      code: "INVALID_JSON",

      message: "Request body contains invalid JSON.",

      details: null,
    };
  }

  // ----------------------------------------------------
  // PRISMA
  // ----------------------------------------------------

  const prismaError = mapPrismaError(error);

  if (prismaError) {
    return prismaError;
  }

  // ----------------------------------------------------
  // APPLICATION ERROR
  // ----------------------------------------------------

  const statusCode = normalizeStatusCode(
    error?.statusCode ?? error?.status,
    500,
  );

  const fallbackCode =
    statusCode >= 500 ? "INTERNAL_SERVER_ERROR" : "REQUEST_FAILED";

  const code = normalizeErrorCode(error?.code, fallbackCode);

  let message =
    typeof error?.message === "string" && error.message.trim()
      ? error.message.trim()
      : "An unexpected error occurred.";

  if (isProduction() && statusCode >= 500) {
    message = "An internal server error occurred.";
  }

  return {
    statusCode,

    code,

    message,

    details: error?.details ?? null,
  };
};

// SAFE DETAILS

const normalizeDetails = (details, statusCode) => {
  if (details === null || details === undefined || statusCode >= 500) {
    return null;
  }

  if (!Array.isArray(details)) {
    return null;
  }

  return details.slice(0, 50).map((item) => {
    if (!item || typeof item !== "object") {
      return {
        message: String(item).slice(0, 500),
      };
    }

    return {
      path: item.path ?? null,

      message: String(item.message ?? "Invalid value.").slice(0, 500),
    };
  });
};

// INTERNAL ERROR LOGGING

const logServerError = ({ error, req, statusCode, code }) => {
  if (statusCode < 500) {
    return;
  }

  const payload = {
    timestamp: new Date().toISOString(),

    type: "APPLICATION_ERROR",

    requestId: req?.requestId ?? null,

    method: req?.method ?? null,

    path: req?.path ?? null,

    statusCode,

    code,

    message: error?.message ?? "Unknown server error",
  };

  if (!isProduction() && error?.stack) {
    payload.stack = error.stack;
  }

  console.error(JSON.stringify(payload));
};

// ERROR HANDLER

const errorHandler = (error, req, res, next) => {
  if (res.headersSent) {
    return next(error);
  }

  const normalized = normalizeError(error);

  const { statusCode, code, message } = normalized;

  const details = normalizeDetails(normalized.details, statusCode);

  // ====================================================
  // RATE LIMIT
  // ====================================================

  if (statusCode === 429 && Number.isFinite(Number(error?.retryAfterSeconds))) {
    res.set(
      "Retry-After",
      String(Math.max(Math.ceil(Number(error.retryAfterSeconds)), 1)),
    );
  }

  // ====================================================
  // NO CACHE
  // ====================================================

  res.set("Cache-Control", "no-store");

  // ====================================================
  // INTERNAL LOG
  // ====================================================

  logServerError({
    error,
    req,
    statusCode,
    code,
  });

  // ====================================================
  // RESPONSE
  //
  // Keep top-level message for existing WalletWise
  // controllers/tests/frontend compatibility.
  //
  // Keep structured error object for new code.
  // ====================================================

  const response = {
    success: false,

    message,

    error: {
      code,
      message,
    },

    requestId: req.requestId ?? null,
  };

  // Existing WalletWise validation tests may inspect
  // "errors", so preserve that legacy field too.
  if (details) {
    response.errors = details;

    response.error.details = details;
  }

  if (!isProduction() && statusCode >= 500 && error?.stack) {
    response.error.stack = error.stack;
  }

  return res.status(statusCode).json(response);
};

// EXPORT

export default errorHandler;
