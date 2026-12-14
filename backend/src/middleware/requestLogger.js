import crypto from "node:crypto";

// REQUEST LOGGER
//
// Structured HTTP request logging.
//
// SECURITY RULE:
//
// Never log:
//
// - Authorization headers
// - cookies
// - request bodies
// - refresh tokens
// - access tokens
// - MFA codes
// - device keys
// - passwords
// - raw query strings
//
// Controllers/services handle security audit events.
// This middleware handles operational HTTP logging.

// CONFIGURATION

const isLoggingEnabled = () => {
  const configured = String(process.env.REQUEST_LOGGING_ENABLED ?? "")
    .trim()
    .toLowerCase();

  if (configured === "false" || configured === "0" || configured === "off") {
    return false;
  }

  return true;
};

// REQUEST ID
//
// Always generate the ID server-side.
//
// Do not trust a client-supplied request ID as the
// canonical identifier.

const createRequestId = () => {
  return crypto.randomUUID();
};

// SAFE PATH
//
// req.originalUrl contains the raw query string.
//
// Example:
//
// /callback?token=SECRET
//
// Therefore never log originalUrl.
//
// req.path excludes the query string.

const getSafePath = (req) => {
  const baseUrl = typeof req.baseUrl === "string" ? req.baseUrl : "";

  const path = typeof req.path === "string" ? req.path : "";

  const combined = `${baseUrl}${path}`;

  if (combined) {
    return combined.slice(0, 1000);
  }

  return "/";
};

// CLIENT IP
//
// Express req.ip respects the application's trust-proxy
// configuration.
//
// Do not manually trust X-Forwarded-For here.

const getClientIp = (req) => {
  const value = req.ip ?? req.socket?.remoteAddress ?? null;

  if (!value) {
    return null;
  }

  return String(value).slice(0, 200);
};

// DURATION

const getDurationMs = (startedAt) => {
  const elapsed = process.hrtime.bigint() - startedAt;

  return Number(elapsed) / 1_000_000;
};

// LOG WRITER

const writeLog = (level, payload) => {
  if (!isLoggingEnabled()) {
    return;
  }

  const serialized = JSON.stringify(payload);

  if (level === "error") {
    console.error(serialized);

    return;
  }

  if (level === "warn") {
    console.warn(serialized);

    return;
  }

  console.info(serialized);
};

// DETERMINE LOG LEVEL

const getLogLevel = (statusCode) => {
  if (statusCode >= 500) {
    return "error";
  }

  if (statusCode >= 400) {
    return "warn";
  }

  return "info";
};

// BUILD COMPLETION LOG
//
// Authentication may execute after requestLogger.
//
// Because this is called when the response finishes,
// req.auth may now contain the authenticated identity.

const buildCompletionLog = ({ req, res, requestId, startedAt, outcome }) => {
  const durationMs = getDurationMs(startedAt);

  return {
    timestamp: new Date().toISOString(),

    type: "HTTP_REQUEST",

    outcome,

    requestId,

    method: req.method,

    path: getSafePath(req),

    statusCode: res.statusCode,

    durationMs: Number(durationMs.toFixed(2)),

    ipAddress: getClientIp(req),

    // ----------------------------------------------
    // AUTHENTICATED CONTEXT
    //
    // IDs only.
    //
    // No email addresses or other profile data.
    // ----------------------------------------------

    userId: req.auth?.userId ?? null,

    sessionId: req.auth?.sessionId ?? null,

    deviceId: req.auth?.deviceId ?? req.session?.deviceId ?? null,

    workspaceId: req.auth?.workspaceId ?? req.workspaceId ?? null,

    workspaceRole: req.auth?.workspaceRole ?? null,
  };
};

// REQUEST LOGGER

const requestLogger = (req, res, next) => {
  const requestId = createRequestId();

  const startedAt = process.hrtime.bigint();

  // ====================================================
  // ATTACH REQUEST ID
  //
  // Downstream middleware/controllers can use:
  //
  // req.requestId
  // ====================================================

  req.requestId = requestId;

  // Allow support/debugging to correlate an API response
  // with backend logs.
  res.set("X-Request-Id", requestId);

  let completed = false;

  // ====================================================
  // NORMAL RESPONSE COMPLETION
  // ====================================================

  res.once("finish", () => {
    completed = true;

    const payload = buildCompletionLog({
      req,
      res,
      requestId,
      startedAt,

      outcome: "COMPLETED",
    });

    writeLog(getLogLevel(res.statusCode), payload);
  });

  // ====================================================
  // CONNECTION CLOSED EARLY
  //
  // "close" also occurs after normal completion, so only
  // log it when finish has not already fired.
  // ====================================================

  res.once("close", () => {
    if (completed) {
      return;
    }

    completed = true;

    const payload = buildCompletionLog({
      req,
      res,
      requestId,
      startedAt,

      outcome: "ABORTED",
    });

    writeLog("warn", payload);
  });

  return next();
};

// EXPORT

export default requestLogger;
