// ======================================================
// WALLETWISE — RATE LIMITER
//
// In-memory rate limiting for single-instance deployments.
//
// Use a shared Redis store when deploying multiple
// production API instances.
// ======================================================

// ======================================================
// CONSTANTS
// ======================================================

const IS_PRODUCTION = process.env.NODE_ENV === "production";

const IS_DEVELOPMENT = process.env.NODE_ENV === "development";

const DEFAULT_WINDOW_MS = 5 * 60 * 1000;

const DEFAULT_MAX_REQUESTS = 1500;

const MAX_STORE_ENTRIES = 50_000;

const CLEANUP_INTERVAL_MS = 60 * 1000;

// ======================================================
// ENVIRONMENT CONFIGURATION
// ======================================================

const readPositiveInteger = (name, fallback) => {
  const value = Number(process.env[name]);

  return Number.isSafeInteger(value) && value > 0 ? value : fallback;
};

const API_WINDOW_MS = readPositiveInteger(
  "API_RATE_LIMIT_WINDOW_MS",
  5 * 60 * 1000,
);

const API_MAX_REQUESTS = readPositiveInteger(
  "API_RATE_LIMIT_MAX_REQUESTS",
  IS_DEVELOPMENT ? 5000 : 1500,
);

// ======================================================
// ERROR
// ======================================================

const createRateLimitError = ({
  message = "Too many requests. Please try again later.",
  retryAfterSeconds,
}) => {
  const error = new Error(message);

  error.statusCode = 429;
  error.code = "RATE_LIMIT_EXCEEDED";
  error.retryAfterSeconds = retryAfterSeconds;

  return error;
};

// ======================================================
// CLIENT IP
// ======================================================

const getClientIp = (req) => {
  const ip = req.ip ?? req.socket?.remoteAddress ?? "unknown";

  return (
    String(ip)
      .trim()
      .replace(/^::ffff:/, "")
      .slice(0, 200) || "unknown"
  );
};

// ======================================================
// AUTHENTICATED USER ID
// ======================================================

const getUserId = (req) => {
  const userId = req.auth?.userId;

  if (userId === null || userId === undefined) {
    return null;
  }

  return String(userId).trim() || null;
};

// ======================================================
// USER + IP KEY
//
// Preserved for security-specific rate limiters.
// ======================================================

const getAuthenticatedUserKey = (req) => {
  const userId = getUserId(req) ?? "anonymous";

  return JSON.stringify([userId, getClientIp(req)]);
};

// ======================================================
// GENERAL API KEY
//
// Authenticated requests: per user.
// Unauthenticated requests: per IP.
//
// Authentication middleware must execute first
// for authenticated user IDs to be available.
// ======================================================

const getApiRequestKey = (req) => {
  const userId = getUserId(req);

  if (userId) {
    return `user:${userId}`;
  }

  return `ip:${getClientIp(req)}`;
};

// ======================================================
// DEFAULT KEY GENERATOR
// ======================================================

const defaultKeyGenerator = (req) => {
  return `ip:${getClientIp(req)}`;
};

// ======================================================
// STORE CLEANUP
//
// Opportunistic cleanup avoids background timers.
//
// Active entries are not evicted to make room for
// new keys, because that would allow existing limits
// to be reset under heavy traffic.
// ======================================================

const cleanupExpiredEntries = ({ store, now }) => {
  for (const [key, entry] of store.entries()) {
    if (entry.resetAt <= now) {
      store.delete(key);
    }
  }
};

// ======================================================
// RESPONSE HEADERS
// ======================================================

const setRateLimitHeaders = ({
  res,
  limit,
  remaining,
  resetAt,
  now = Date.now(),
}) => {
  const resetSeconds = Math.max(Math.ceil((resetAt - now) / 1000), 0);

  res.set("RateLimit-Limit", String(limit));

  res.set("RateLimit-Remaining", String(Math.max(remaining, 0)));

  res.set("RateLimit-Reset", String(resetSeconds));
};

// ======================================================
// SKIP GENERAL API REQUESTS
//
// CORS preflight requests should not consume
// the general API allowance.
// ======================================================

const skipGeneralApiRequest = (req) => {
  return req.method === "OPTIONS";
};

// ======================================================
// CREATE RATE LIMITER
// ======================================================

const createRateLimiter = ({
  windowMs = DEFAULT_WINDOW_MS,
  maxRequests = DEFAULT_MAX_REQUESTS,
  keyGenerator = defaultKeyGenerator,
  message = "Too many requests. Please try again later.",
  skip = null,
} = {}) => {
  // ====================================================
  // VALIDATE CONFIGURATION
  // ====================================================

  if (!Number.isSafeInteger(windowMs) || windowMs <= 0) {
    throw new Error("Rate limiter windowMs must be a positive integer.");
  }

  if (!Number.isSafeInteger(maxRequests) || maxRequests < 1) {
    throw new Error("Rate limiter maxRequests must be a positive integer.");
  }

  if (typeof keyGenerator !== "function") {
    throw new Error("Rate limiter keyGenerator must be a function.");
  }

  if (skip !== null && typeof skip !== "function") {
    throw new Error("Rate limiter skip must be a function or null.");
  }

  // Each limiter has an independent store.

  const store = new Map();

  let lastCleanupAt = Date.now();

  // ====================================================
  // MIDDLEWARE
  // ====================================================

  return (req, res, next) => {
    try {
      // ------------------------------------------------
      // OPTIONAL SKIP
      // ------------------------------------------------

      if (skip?.(req)) {
        return next();
      }

      const now = Date.now();

      // ------------------------------------------------
      // PERIODIC CLEANUP
      // ------------------------------------------------

      if (now - lastCleanupAt >= CLEANUP_INTERVAL_MS) {
        cleanupExpiredEntries({
          store,
          now,
        });

        lastCleanupAt = now;
      }

      // ------------------------------------------------
      // REQUEST KEY
      // ------------------------------------------------

      const generatedKey = keyGenerator(req);

      const key =
        String(generatedKey ?? "unknown")
          .trim()
          .slice(0, 500) || "unknown";

      // ------------------------------------------------
      // FIND EXISTING ENTRY
      // ------------------------------------------------

      let entry = store.get(key);

      if (entry && entry.resetAt <= now) {
        store.delete(key);

        entry = undefined;
      }

      // ------------------------------------------------
      // CREATE NEW ENTRY
      // ------------------------------------------------

      if (!entry) {
        if (store.size >= MAX_STORE_ENTRIES) {
          cleanupExpiredEntries({
            store,
            now,
          });

          lastCleanupAt = now;
        }

        // Prevent uncontrolled memory growth without
        // resetting active clients' rate limits.

        if (store.size >= MAX_STORE_ENTRIES) {
          const retryAfterSeconds = Math.max(
            Math.ceil(Math.min(windowMs, CLEANUP_INTERVAL_MS) / 1000),
            1,
          );

          res.set("Retry-After", String(retryAfterSeconds));

          setRateLimitHeaders({
            res,
            limit: maxRequests,
            remaining: 0,
            resetAt: now + retryAfterSeconds * 1000,
            now,
          });

          return next(
            createRateLimitError({
              message: "The server is busy. Please try again shortly.",
              retryAfterSeconds,
            }),
          );
        }

        entry = {
          count: 0,
          resetAt: now + windowMs,
        };

        store.set(key, entry);
      }

      // ------------------------------------------------
      // LIMIT EXCEEDED
      // ------------------------------------------------

      if (entry.count >= maxRequests) {
        const retryAfterSeconds = Math.max(
          Math.ceil((entry.resetAt - now) / 1000),
          1,
        );

        setRateLimitHeaders({
          res,
          limit: maxRequests,
          remaining: 0,
          resetAt: entry.resetAt,
          now,
        });

        res.set("Retry-After", String(retryAfterSeconds));

        return next(
          createRateLimitError({
            message,
            retryAfterSeconds,
          }),
        );
      }

      // ------------------------------------------------
      // ACCEPT REQUEST
      // ------------------------------------------------

      entry.count += 1;

      setRateLimitHeaders({
        res,
        limit: maxRequests,
        remaining: maxRequests - entry.count,
        resetAt: entry.resetAt,
        now,
      });

      return next();
    } catch (error) {
      return next(error);
    }
  };
};

// ======================================================
// GENERAL API LIMITER
//
// Production: 1,500 requests / 5 minutes
// Development: 5,000 requests / 5 minutes
//
// Configurable through environment variables.
//
// Supports dashboard loading, charts, transactions,
// budgets, financial plans and insights.
// ======================================================

export const apiRateLimiter = createRateLimiter({
  windowMs: API_WINDOW_MS,

  maxRequests: API_MAX_REQUESTS,

  keyGenerator: getApiRequestKey,

  skip: skipGeneralApiRequest,

  message: "Too many API requests. Please try again shortly.",
});

// ======================================================
// DEVELOPMENT SESSION
//
// 20 attempts / 15 minutes / IP
// ======================================================

export const devSessionRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,

  maxRequests: 20,

  message:
    "Too many development authentication attempts. Please try again later.",
});

// ======================================================
// REFRESH TOKEN
//
// 30 attempts / 10 minutes / IP
// ======================================================

export const refreshTokenRateLimiter = createRateLimiter({
  windowMs: 10 * 60 * 1000,

  maxRequests: 30,

  message: "Too many token refresh attempts. Please try again later.",
});

// ======================================================
// MFA VERIFICATION
//
// 8 attempts / 10 minutes / user + IP
// ======================================================

export const mfaRateLimiter = createRateLimiter({
  windowMs: 10 * 60 * 1000,

  maxRequests: 8,

  keyGenerator: getAuthenticatedUserKey,

  message: "Too many MFA verification attempts. Please try again later.",
});

// ======================================================
// MFA SETUP
//
// 5 attempts / 15 minutes / user + IP
// ======================================================

export const mfaSetupRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,

  maxRequests: 5,

  keyGenerator: getAuthenticatedUserKey,

  message: "Too many MFA setup attempts. Please try again later.",
});

// ======================================================
// SENSITIVE SECURITY ACTIONS
//
// 15 actions / 15 minutes / user + IP
// ======================================================

export const sensitiveSecurityRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,

  maxRequests: 15,

  keyGenerator: getAuthenticatedUserKey,

  message: "Too many security changes. Please try again later.",
});

// ======================================================
// SECURITY AUDIT READS
//
// 60 requests / 15 minutes / user + IP
// ======================================================

export const auditRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,

  maxRequests: 60,

  keyGenerator: getAuthenticatedUserKey,

  message: "Too many security audit requests. Please try again later.",
});

// ======================================================
// WALLETWISE AI
//
// Independent limit for expensive AI operations.
//
// 30 requests / minute / user
// ======================================================

export const aiRateLimiter = createRateLimiter({
  windowMs: 60 * 1000,

  maxRequests: readPositiveInteger("AI_RATE_LIMIT_MAX_REQUESTS", 30),

  keyGenerator: getApiRequestKey,

  message: "Too many WalletWise AI requests. Please try again shortly.",
});

// ======================================================
// INSIGHT GENERATION
//
// Prevent repeated recommendation generation.
//
// 10 requests / 5 minutes / user
// ======================================================

export const insightRefreshRateLimiter = createRateLimiter({
  windowMs: 5 * 60 * 1000,

  maxRequests: readPositiveInteger(
    "INSIGHT_REFRESH_RATE_LIMIT_MAX_REQUESTS",
    10,
  ),

  keyGenerator: getApiRequestKey,

  message: "Too many insight refresh requests. Please try again shortly.",
});

// ======================================================
// EXPORT FACTORY
// ======================================================

export { createRateLimiter };

export default apiRateLimiter;
