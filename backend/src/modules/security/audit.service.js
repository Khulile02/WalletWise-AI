import auditRepository from "./audit.repository.js";

// SECURITY EVENT TYPES

export const SECURITY_EVENTS = {
  LOGIN_SUCCESS: "LOGIN_SUCCESS",
  LOGIN_FAILED: "LOGIN_FAILED",

  SESSION_CREATED: "SESSION_CREATED",
  SESSION_REVOKED: "SESSION_REVOKED",

  TOKEN_REFRESHED: "TOKEN_REFRESHED",
  REFRESH_TOKEN_REUSE: "REFRESH_TOKEN_REUSE",

  LOGOUT: "LOGOUT",
  LOGOUT_ALL: "LOGOUT_ALL",

  DEVICE_REGISTERED: "DEVICE_REGISTERED",
  DEVICE_RECOGNISED: "DEVICE_RECOGNISED",
  DEVICE_TRUSTED: "DEVICE_TRUSTED",
  DEVICE_UNTRUSTED: "DEVICE_UNTRUSTED",
  DEVICE_REVOKED: "DEVICE_REVOKED",

  MFA_SETUP_STARTED: "MFA_SETUP_STARTED",
  MFA_ENABLED: "MFA_ENABLED",
  MFA_DISABLED: "MFA_DISABLED",
  MFA_FAILED: "MFA_FAILED",

  HIGH_RISK_LOGIN: "HIGH_RISK_LOGIN",
};

// SEVERITY

export const SECURITY_SEVERITY = {
  INFO: "INFO",
  WARNING: "WARNING",
  HIGH: "HIGH",
  CRITICAL: "CRITICAL",
};

// ALLOWED VALUES

const ALLOWED_EVENT_TYPES = new Set(Object.values(SECURITY_EVENTS));

const ALLOWED_SEVERITIES = new Set(Object.values(SECURITY_SEVERITY));

// SENSITIVE KEYS
//
// Never write these values into audit metadata.

const SENSITIVE_KEYS = new Set([
  "password",
  "passwordhash",

  "token",
  "tokenhash",

  "accesstoken",
  "refreshtoken",

  "authorization",
  "cookie",

  "secret",
  "secretencrypted",

  "apikey",
  "api_key",

  "totp",
  "totpsecret",

  "mfacode",
  "devicekey",
]);

// ERROR

const createAuditError = (
  message,
  { statusCode = 400, code = "AUDIT_ERROR" } = {},
) => {
  const error = new Error(message);

  error.statusCode = statusCode;

  error.code = code;

  return error;
};

// SANITIZE AUDIT VALUE

const sanitizeValue = (value, depth = 0) => {
  if (value === null || value === undefined) {
    return value;
  }

  if (depth > 6) {
    return "[MAX_DEPTH]";
  }

  if (value instanceof Date) {
    return value.toISOString();
  }

  if (Array.isArray(value)) {
    return value.map((item) => sanitizeValue(item, depth + 1));
  }

  if (typeof value === "object") {
    const output = {};

    for (const [key, childValue] of Object.entries(value)) {
      if (SENSITIVE_KEYS.has(key.toLowerCase())) {
        output[key] = "[REDACTED]";

        continue;
      }

      output[key] = sanitizeValue(childValue, depth + 1);
    }

    return output;
  }

  if (typeof value === "string") {
    return value.slice(0, 2000);
  }

  return value;
};

// NORMALIZE OPTIONAL STRING

const normalizeOptionalString = (value, maxLength = 1000) => {
  if (value === null || value === undefined) {
    return null;
  }

  const normalized = String(value).trim();

  if (!normalized) {
    return null;
  }

  return normalized.slice(0, maxLength);
};

// NORMALIZE LIMIT

const normalizeLimit = (value, fallback) => {
  const parsed = Number.parseInt(String(value ?? ""), 10);

  if (!Number.isFinite(parsed) || parsed < 1) {
    return fallback;
  }

  return Math.min(parsed, 100);
};

// VALIDATE EVENT TYPE

const normalizeEventType = (eventType) => {
  const normalized = String(eventType ?? "")
    .trim()
    .toUpperCase();

  if (!ALLOWED_EVENT_TYPES.has(normalized)) {
    throw createAuditError("Invalid security audit event type.", {
      code: "INVALID_AUDIT_EVENT_TYPE",
    });
  }

  return normalized;
};

// VALIDATE SEVERITY

const normalizeSeverity = (severity) => {
  const normalized = String(severity ?? SECURITY_SEVERITY.INFO)
    .trim()
    .toUpperCase();

  if (!ALLOWED_SEVERITIES.has(normalized)) {
    throw createAuditError("Invalid security audit severity.", {
      code: "INVALID_AUDIT_SEVERITY",
    });
  }

  return normalized;
};

// RECORD AUDIT EVENT

const record = async ({
  userId = null,
  sessionId = null,
  deviceId = null,

  eventType,
  severity = SECURITY_SEVERITY.INFO,

  ipAddress = null,
  userAgent = null,

  metadata = null,
}) => {
  const normalizedEventType = normalizeEventType(eventType);

  const normalizedSeverity = normalizeSeverity(severity);

  const safeMetadata =
    metadata === null || metadata === undefined
      ? null
      : sanitizeValue(metadata);

  return auditRepository.createEvent({
    userId: normalizeOptionalString(userId, 100),

    sessionId: normalizeOptionalString(sessionId, 100),

    deviceId: normalizeOptionalString(deviceId, 100),

    eventType: normalizedEventType,

    severity: normalizedSeverity,

    ipAddress: normalizeOptionalString(ipAddress, 100),

    userAgent: normalizeOptionalString(userAgent, 1000),

    metadata: safeMetadata,

    occurredAt: new Date(),
  });
};

// RECORD SAFELY
//
// Audit failures should normally not break the security
// action that triggered the log.

const recordSafely = async (event) => {
  try {
    return await record(event);
  } catch (error) {
    console.error("SECURITY AUDIT WRITE FAILED", {
      eventType: event?.eventType ?? "UNKNOWN",

      message: error?.message ?? "Unknown audit error",
    });

    return null;
  }
};

// REQUIRE USER

const requireUserId = (userId) => {
  if (!userId) {
    throw createAuditError("Authentication is required.", {
      statusCode: 401,
      code: "AUTHENTICATION_REQUIRED",
    });
  }

  return userId;
};

// GET USER EVENTS

const getUserEvents = async ({ userId, limit = 50 }) => {
  requireUserId(userId);

  const events = await auditRepository.findByUserId({
    userId,

    limit: normalizeLimit(limit, 50),
  });

  return events.map((event) => ({
    id: event.id,

    eventType: event.eventType,

    severity: event.severity,

    sessionId: event.sessionId,

    deviceId: event.deviceId,

    ipAddress: event.ipAddress,

    userAgent: event.userAgent,

    metadata: event.metadata,

    occurredAt: event.occurredAt,
  }));
};

// GET SESSION EVENTS
//
// Ownership is enforced by userId + sessionId.

const getSessionEvents = async ({ userId, sessionId, limit = 50 }) => {
  requireUserId(userId);

  if (!sessionId) {
    throw createAuditError("Session ID is required.", {
      code: "SESSION_ID_REQUIRED",
    });
  }

  return auditRepository.findBySessionId({
    userId,
    sessionId,

    limit: normalizeLimit(limit, 50),
  });
};

// GET DEVICE EVENTS
//
// Ownership is enforced by userId + deviceId.

const getDeviceEvents = async ({ userId, deviceId, limit = 50 }) => {
  requireUserId(userId);

  if (!deviceId) {
    throw createAuditError("Device ID is required.", {
      code: "DEVICE_ID_REQUIRED",
    });
  }

  return auditRepository.findByDeviceId({
    userId,
    deviceId,

    limit: normalizeLimit(limit, 50),
  });
};

// COUNT SECURITY EVENTS
//
// Used by deterministic risk scoring.

const countEventsSince = async ({ userId, eventType, since }) => {
  requireUserId(userId);

  return auditRepository.countByTypeSince({
    userId,

    eventType: normalizeEventType(eventType),

    since,
  });
};

// RECENT EVENT LOOKUP

const getRecentEventsByType = async ({
  userId,
  eventType,
  since,
  limit = 20,
}) => {
  requireUserId(userId);

  return auditRepository.findRecentByType({
    userId,

    eventType: normalizeEventType(eventType),

    since,

    limit: normalizeLimit(limit, 20),
  });
};

// EXPORT

const auditService = {
  record,
  recordSafely,

  getUserEvents,

  getSessionEvents,
  getDeviceEvents,

  countEventsSince,

  getRecentEventsByType,
};

export default auditService;
