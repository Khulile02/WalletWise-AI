import "dotenv/config";

// WALLETWISE ENVIRONMENT CONFIGURATION
//
// This file validates environment configuration once at
// application startup.
//
// IMPORTANT:
//
// Never log secret values from this file.

// ERROR

const createEnvironmentError = (message) => {
  const error = new Error(message);

  error.code = "ENVIRONMENT_CONFIGURATION_ERROR";

  return error;
};

// STRING

const getString = (name, { fallback = null, required = false } = {}) => {
  const value = String(process.env[name] ?? "").trim();

  if (!value) {
    if (required) {
      throw createEnvironmentError(`${name} is not configured.`);
    }

    return fallback;
  }

  return value;
};

// POSITIVE INTEGER

const getPositiveInteger = (
  name,
  fallback,
  { min = 1, max = Number.MAX_SAFE_INTEGER } = {},
) => {
  const raw = process.env[name];

  if (raw === undefined || raw === null || raw === "") {
    return fallback;
  }

  const value = Number.parseInt(String(raw), 10);

  if (!Number.isInteger(value) || value < min || value > max) {
    throw createEnvironmentError(
      `${name} must be an integer between ${min} and ${max}.`,
    );
  }

  return value;
};

// BOOLEAN

const getBoolean = (name, fallback = false) => {
  const raw = process.env[name];

  if (raw === undefined || raw === null || raw === "") {
    return fallback;
  }

  const value = String(raw).trim().toLowerCase();

  if (["true", "1", "yes", "on"].includes(value)) {
    return true;
  }

  if (["false", "0", "no", "off"].includes(value)) {
    return false;
  }

  throw createEnvironmentError(`${name} must be true or false.`);
};

// NODE ENVIRONMENT

const NODE_ENV = getString("NODE_ENV", {
  fallback: "development",
});

const allowedNodeEnvironments = new Set(["development", "test", "production"]);

if (!allowedNodeEnvironments.has(NODE_ENV)) {
  throw createEnvironmentError(
    "NODE_ENV must be development, test, or production.",
  );
}

// DATABASE

const DATABASE_URL = getString("DATABASE_URL", {
  required: true,
});

try {
  const parsed = new URL(DATABASE_URL);

  if (parsed.protocol !== "postgresql:" && parsed.protocol !== "postgres:") {
    throw new Error();
  }
} catch {
  throw createEnvironmentError(
    "DATABASE_URL must be a valid PostgreSQL connection URL.",
  );
}

// SERVER

const PORT = getPositiveInteger("PORT", 5000, {
  min: 1,
  max: 65535,
});

const TRUST_PROXY = getBoolean("TRUST_PROXY", false);

// CORS

const CORS_ORIGINS = getString("CORS_ORIGINS", {
  fallback: "http://localhost:5173",
})
  .split(",")
  .map((value) => value.trim())
  .filter(Boolean);

if (CORS_ORIGINS.length === 0) {
  throw createEnvironmentError("At least one CORS origin must be configured.");
}

// BODY LIMITS

const JSON_BODY_LIMIT = getString("JSON_BODY_LIMIT", {
  fallback: "1mb",
});

const URLENCODED_BODY_LIMIT = getString("URLENCODED_BODY_LIMIT", {
  fallback: "100kb",
});

// JWT

const JWT_ACCESS_SECRET = getString("JWT_ACCESS_SECRET", {
  required: true,
});

if (Buffer.byteLength(JWT_ACCESS_SECRET, "utf8") < 32) {
  throw createEnvironmentError(
    "JWT_ACCESS_SECRET must be at least 32 bytes long.",
  );
}

const JWT_ISSUER = getString("JWT_ISSUER", {
  fallback: "walletwise-api",
});

const JWT_AUDIENCE = getString("JWT_AUDIENCE", {
  fallback: "walletwise-web",
});

const JWT_ACCESS_TTL_MINUTES = getPositiveInteger(
  "JWT_ACCESS_TTL_MINUTES",
  15,
  {
    min: 1,
    max: 1440,
  },
);

const REFRESH_TOKEN_TTL_DAYS = getPositiveInteger(
  "REFRESH_TOKEN_TTL_DAYS",
  30,
  {
    min: 1,
    max: 365,
  },
);

// DEVELOPMENT AUTHENTICATION
//
// Optional.
//
// auth.service.js still blocks development authentication
// in production.

const DEV_AUTH_EMAIL = getString("DEV_AUTH_EMAIL", {
  fallback: null,
});

const DEV_WORKSPACE_ID = getString("DEV_WORKSPACE_ID", {
  fallback: null,
});

// MFA

const MFA_ENCRYPTION_KEY = getString("MFA_ENCRYPTION_KEY", {
  required: true,
});

let decodedMfaEncryptionKey;

try {
  decodedMfaEncryptionKey = Buffer.from(MFA_ENCRYPTION_KEY, "base64url");
} catch {
  throw createEnvironmentError("MFA_ENCRYPTION_KEY must be valid base64url.");
}

if (decodedMfaEncryptionKey.length !== 32) {
  throw createEnvironmentError(
    "MFA_ENCRYPTION_KEY must decode to exactly 32 bytes.",
  );
}

const MFA_ISSUER = getString("MFA_ISSUER", {
  fallback: "WalletWise",
});

// REQUEST LOGGING

const REQUEST_LOGGING_ENABLED = getBoolean("REQUEST_LOGGING_ENABLED", true);

// PUBLIC CONFIG OBJECT
//
// Secret values are included because backend services may
// need them later.
//
// NEVER:
// console.log(env)
// JSON.stringify(env)
// return env from an API endpoint

export const env = Object.freeze({
  NODE_ENV,

  DATABASE_URL,

  PORT,

  TRUST_PROXY,

  CORS_ORIGINS,

  JSON_BODY_LIMIT,
  URLENCODED_BODY_LIMIT,

  JWT_ACCESS_SECRET,
  JWT_ISSUER,
  JWT_AUDIENCE,

  JWT_ACCESS_TTL_MINUTES,
  REFRESH_TOKEN_TTL_DAYS,

  DEV_AUTH_EMAIL,
  DEV_WORKSPACE_ID,

  MFA_ENCRYPTION_KEY,
  MFA_ISSUER,

  REQUEST_LOGGING_ENABLED,
});

// SAFE PUBLIC CONFIG
//
// Safe for startup diagnostics if ever needed.
//
// Contains NO secrets.

export const safeEnvironmentSummary = Object.freeze({
  nodeEnv: NODE_ENV,

  port: PORT,

  trustProxy: TRUST_PROXY,

  corsOrigins: CORS_ORIGINS,

  jwtIssuer: JWT_ISSUER,

  jwtAudience: JWT_AUDIENCE,

  jwtAccessTtlMinutes: JWT_ACCESS_TTL_MINUTES,

  refreshTokenTtlDays: REFRESH_TOKEN_TTL_DAYS,

  mfaIssuer: MFA_ISSUER,

  requestLoggingEnabled: REQUEST_LOGGING_ENABLED,
});

export default env;
