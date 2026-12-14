import crypto from "node:crypto";

import { SignJWT, jwtVerify } from "jose";

// CONFIG

const parsePositiveInteger = (value, fallback) => {
  const parsed = Number.parseInt(String(value ?? ""), 10);

  if (!Number.isFinite(parsed) || parsed <= 0) {
    return fallback;
  }

  return parsed;
};

const ACCESS_TOKEN_TTL_MINUTES = parsePositiveInteger(
  process.env.JWT_ACCESS_TTL_MINUTES,
  15,
);

const REFRESH_TOKEN_TTL_DAYS = parsePositiveInteger(
  process.env.REFRESH_TOKEN_TTL_DAYS,
  30,
);

const JWT_ISSUER = process.env.JWT_ISSUER ?? "walletwise-api";

const JWT_AUDIENCE = process.env.JWT_AUDIENCE ?? "walletwise-web";

// ACCESS TOKEN SECRET

const getAccessTokenSecret = () => {
  const secret = process.env.JWT_ACCESS_SECRET;

  if (!secret) {
    const error = new Error("JWT_ACCESS_SECRET is not configured.");

    error.code = "AUTH_CONFIGURATION_ERROR";

    throw error;
  }

  if (Buffer.byteLength(secret, "utf8") < 32) {
    const error = new Error(
      "JWT_ACCESS_SECRET must be at least 32 bytes long.",
    );

    error.code = "AUTH_CONFIGURATION_ERROR";

    throw error;
  }

  return new TextEncoder().encode(secret);
};

// AUTH ERROR

const createUnauthorizedError = (
  message = "Invalid or expired access token.",
) => {
  const error = new Error(message);

  error.statusCode = 401;

  error.code = "INVALID_ACCESS_TOKEN";

  return error;
};

// ACCESS TOKEN
//
// Access tokens are short-lived JWTs.
//
// They contain:
// - user ID
// - session ID
//
// They deliberately do NOT contain financial data.

const signAccessToken = async ({ userId, sessionId }) => {
  if (!userId || !sessionId) {
    throw new Error(
      "userId and sessionId are required to create an access token.",
    );
  }

  const secret = getAccessTokenSecret();

  return new SignJWT({
    sid: sessionId,

    tokenUse: "access",
  })
    .setProtectedHeader({
      alg: "HS256",

      typ: "JWT",
    })
    .setSubject(userId)
    .setIssuer(JWT_ISSUER)
    .setAudience(JWT_AUDIENCE)
    .setJti(crypto.randomUUID())
    .setIssuedAt()
    .setExpirationTime(`${ACCESS_TOKEN_TTL_MINUTES}m`)
    .sign(secret);
};

// VERIFY ACCESS TOKEN

const verifyAccessToken = async (token) => {
  if (!token || typeof token !== "string") {
    throw createUnauthorizedError();
  }

  try {
    const secret = getAccessTokenSecret();

    const { payload } = await jwtVerify(token, secret, {
      issuer: JWT_ISSUER,

      audience: JWT_AUDIENCE,

      algorithms: ["HS256"],
    });

    if (payload.tokenUse !== "access") {
      throw createUnauthorizedError();
    }

    if (!payload.sub || !payload.sid) {
      throw createUnauthorizedError();
    }

    return {
      userId: payload.sub,

      sessionId: payload.sid,

      tokenId: payload.jti ?? null,

      issuedAt: payload.iat ?? null,

      expiresAt: payload.exp ?? null,
    };
  } catch (error) {
    if (error?.code === "AUTH_CONFIGURATION_ERROR") {
      throw error;
    }

    throw createUnauthorizedError();
  }
};

// REFRESH TOKEN
//
// Refresh tokens are NOT JWTs.
//
// They are random opaque secrets.
//
// Only their SHA-256 hash will be stored in PostgreSQL.

const generateRefreshToken = () => {
  return crypto.randomBytes(64).toString("base64url");
};

// HASH REFRESH TOKEN

const hashRefreshToken = (token) => {
  if (!token || typeof token !== "string") {
    throw new Error("Refresh token is required.");
  }

  return crypto.createHash("sha256").update(token, "utf8").digest("hex");
};

// REFRESH EXPIRY

const getRefreshTokenExpiresAt = () => {
  const expiresAt = new Date();

  expiresAt.setUTCDate(expiresAt.getUTCDate() + REFRESH_TOKEN_TTL_DAYS);

  return expiresAt;
};

// CREATE REFRESH TOKEN MATERIAL
//
// Initial login:
//
// createRefreshTokenMaterial()
//
// Rotation:
//
// createRefreshTokenMaterial({
//   familyId: oldToken.familyId
// })
//
// This preserves the token family across rotations.

const createRefreshTokenMaterial = ({
  familyId = crypto.randomUUID(),
} = {}) => {
  const token = generateRefreshToken();

  return {
    token,

    tokenHash: hashRefreshToken(token),

    familyId,

    expiresAt: getRefreshTokenExpiresAt(),
  };
};

// PUBLIC CONFIG

const getTokenConfiguration = () => {
  return {
    accessTokenTtlMinutes: ACCESS_TOKEN_TTL_MINUTES,

    refreshTokenTtlDays: REFRESH_TOKEN_TTL_DAYS,

    issuer: JWT_ISSUER,

    audience: JWT_AUDIENCE,
  };
};

// EXPORT

const tokenService = {
  signAccessToken,
  verifyAccessToken,

  generateRefreshToken,
  hashRefreshToken,
  createRefreshTokenMaterial,

  getRefreshTokenExpiresAt,
  getTokenConfiguration,
};

export default tokenService;
