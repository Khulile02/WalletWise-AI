import authRepository from "./auth.repository.js";
import tokenService from "./token.service.js";

// SETTINGS

const SESSION_ACTIVITY_WRITE_INTERVAL_MS = 5 * 60 * 1000;

// ERRORS

const createAuthError = (
  message,
  { statusCode = 401, code = "AUTHENTICATION_FAILED", metadata = null } = {},
) => {
  const error = new Error(message);

  error.statusCode = statusCode;
  error.code = code;

  if (metadata) {
    error.metadata = metadata;
  }

  return error;
};

const invalidRefreshTokenError = () =>
  createAuthError("Invalid or expired refresh token.", {
    statusCode: 401,
    code: "INVALID_REFRESH_TOKEN",
  });

const invalidSessionError = () =>
  createAuthError("Your session is no longer valid. Please sign in again.", {
    statusCode: 401,
    code: "INVALID_SESSION",
  });

// DATE HELPERS

const isExpired = (value, now = new Date()) => {
  if (!value) {
    return true;
  }

  return new Date(value).getTime() <= now.getTime();
};

const earlierDate = (first, second) => {
  const firstDate = new Date(first);

  const secondDate = new Date(second);

  return firstDate.getTime() <= secondDate.getTime() ? firstDate : secondDate;
};

// SAFE SESSION RESPONSE
//
// Never expose:
//
// - refresh-token hashes
// - refresh-token database rows
// - internal token-family information

const toPublicSession = (session) => {
  if (!session) {
    return null;
  }

  return {
    id: session.id,

    userId: session.userId,

    deviceId: session.deviceId ?? null,

    ipAddress: session.ipAddress ?? null,

    userAgent: session.userAgent ?? null,

    createdAt: session.createdAt,

    lastActiveAt: session.lastActiveAt,

    expiresAt: session.expiresAt,

    revokedAt: session.revokedAt ?? null,

    revokeReason: session.revokeReason ?? null,
  };
};

// TOKEN RESPONSE

const buildTokenResponse = ({
  accessToken,
  refreshToken,
  refreshExpiresAt,
}) => {
  const config = tokenService.getTokenConfiguration();

  return {
    accessToken,

    tokenType: "Bearer",

    accessTokenExpiresIn: config.accessTokenTtlMinutes * 60,

    refreshToken,

    refreshTokenExpiresAt: refreshExpiresAt,
  };
};

// CREATE SESSION
//
// Used only after identity verification succeeds.
//
// Flow:
//
// user verified
//      ↓
// refresh material generated
//      ↓
// Session created
//      ↓
// refresh-token HASH stored
//      ↓
// access JWT created
//      ↓
// raw refresh token returned once

const createSession = async ({
  userId,
  ipAddress = null,
  userAgent = null,
}) => {
  if (!userId) {
    throw createAuthError("Authenticated user is required.", {
      statusCode: 400,
      code: "USER_REQUIRED",
    });
  }

  const user = await authRepository.findUserById(userId);

  if (!user) {
    throw createAuthError("Unable to create session.", {
      statusCode: 401,
      code: "USER_NOT_FOUND",
    });
  }

  // The first refresh-token expiry defines the maximum
  // lifetime of this server-side login session.
  const refreshMaterial = tokenService.createRefreshTokenMaterial();

  let session = null;

  try {
    session = await authRepository.createSession({
      userId,

      ipAddress,
      userAgent,

      expiresAt: refreshMaterial.expiresAt,
    });

    await authRepository.createRefreshToken({
      sessionId: session.id,

      tokenHash: refreshMaterial.tokenHash,

      familyId: refreshMaterial.familyId,

      expiresAt: refreshMaterial.expiresAt,
    });

    const accessToken = await tokenService.signAccessToken({
      userId,

      sessionId: session.id,
    });

    return {
      user,

      session: toPublicSession(session),

      tokens: buildTokenResponse({
        accessToken,

        refreshToken: refreshMaterial.token,

        refreshExpiresAt: refreshMaterial.expiresAt,
      }),
    };
  } catch (error) {
    // If anything fails after Session creation,
    // leave no partially active session behind.
    if (session?.id) {
      try {
        await authRepository.revokeSession({
          sessionId: session.id,

          reason: "SESSION_CREATION_FAILED",
        });

        await authRepository.revokeSessionRefreshTokens({
          sessionId: session.id,
        });
      } catch (cleanupError) {
        console.error(
          "Failed to clean up incomplete WalletWise session:",
          cleanupError,
        );
      }
    }

    throw error;
  }
};

// REFRESH-TOKEN REUSE RESPONSE
//
// Example:
//
// login -> Token A
//
// refresh:
// Token A -> Token B
//
// Token A presented again
//      ↓
// Token A.usedAt != null
//      ↓
// revoke token family + Session

const handleRefreshTokenReuse = async (refreshTokenRecord) => {
  const sessionId = refreshTokenRecord?.sessionId ?? null;

  const familyId = refreshTokenRecord?.familyId ?? null;

  const session = refreshTokenRecord?.session ?? null;

  if (familyId) {
    await authRepository.revokeRefreshTokenFamily({
      familyId,
    });
  }

  if (sessionId) {
    await authRepository.revokeSessionRefreshTokens({
      sessionId,
    });

    await authRepository.revokeSession({
      sessionId,

      reason: "REFRESH_TOKEN_REUSE",
    });
  }

  throw createAuthError(
    "This session was revoked because refresh-token reuse was detected. Please sign in again.",
    {
      statusCode: 401,

      code: "REFRESH_TOKEN_REUSE_DETECTED",

      metadata: {
        userId: session?.userId ?? null,

        sessionId,

        deviceId: session?.deviceId ?? null,
      },
    },
  );
};

// ROTATE REFRESH TOKEN
//
// Token A
//    ↓
// mark A used
//    ↓
// create Token B
//    ↓
// store B hash
//    ↓
// issue new access JWT
//
// IMPORTANT:
//
// Refresh rotation does NOT extend the maximum lifetime
// of the Session.
//
// The new refresh token expires no later than
// Session.expiresAt.

const refreshSession = async ({ refreshToken }) => {
  if (!refreshToken || typeof refreshToken !== "string") {
    throw invalidRefreshTokenError();
  }

  const now = new Date();

  const tokenHash = tokenService.hashRefreshToken(refreshToken);

  const existing = await authRepository.findRefreshTokenByHash(tokenHash);

  // Do not reveal whether the hash exists.
  if (!existing) {
    throw invalidRefreshTokenError();
  }

  // ====================================================
  // REUSE DETECTION
  // ====================================================

  if (existing.usedAt) {
    await handleRefreshTokenReuse(existing);
  }

  // A normally revoked token is invalid but is not
  // automatically treated as theft/reuse.
  if (existing.revokedAt) {
    throw invalidRefreshTokenError();
  }

  if (isExpired(existing.expiresAt, now)) {
    throw invalidRefreshTokenError();
  }

  const session = existing.session;

  if (!session) {
    throw invalidSessionError();
  }

  if (session.revokedAt || isExpired(session.expiresAt, now)) {
    throw invalidSessionError();
  }

  // ====================================================
  // CONSUME OLD TOKEN ONCE
  //
  // updateMany makes this atomic.
  //
  // Two simultaneous refresh requests using the same
  // token cannot both succeed.
  // ====================================================

  const consumed = await authRepository.consumeRefreshToken({
    tokenId: existing.id,

    now,
  });

  if (consumed.count !== 1) {
    const latest = await authRepository.findRefreshTokenByHash(tokenHash);

    if (latest?.usedAt) {
      await handleRefreshTokenReuse(latest);
    }

    throw invalidRefreshTokenError();
  }

  // ====================================================
  // CREATE NEXT TOKEN
  // ====================================================

  const nextRefreshMaterial = tokenService.createRefreshTokenMaterial({
    familyId: existing.familyId,
  });

  // Rotation must never extend the login-session lifetime.
  const nextRefreshExpiresAt = earlierDate(
    nextRefreshMaterial.expiresAt,
    session.expiresAt,
  );

  try {
    await authRepository.createRefreshToken({
      sessionId: session.id,

      tokenHash: nextRefreshMaterial.tokenHash,

      familyId: existing.familyId,

      expiresAt: nextRefreshExpiresAt,
    });

    const accessToken = await tokenService.signAccessToken({
      userId: session.userId,

      sessionId: session.id,
    });

    await touchSessionIfNeeded(session, now);

    return {
      user: session.user,

      session: toPublicSession(session),

      tokens: buildTokenResponse({
        accessToken,

        refreshToken: nextRefreshMaterial.token,

        refreshExpiresAt: nextRefreshExpiresAt,
      }),
    };
  } catch (error) {
    // The old token is already consumed.
    //
    // If rotation fails after that point, revoke the
    // family and Session instead of leaving a broken
    // authentication chain.
    try {
      await authRepository.revokeRefreshTokenFamily({
        familyId: existing.familyId,
      });

      await authRepository.revokeSessionRefreshTokens({
        sessionId: session.id,
      });

      await authRepository.revokeSession({
        sessionId: session.id,

        reason: "REFRESH_ROTATION_FAILED",
      });
    } catch (cleanupError) {
      console.error("Failed to clean up refresh-token rotation:", cleanupError);
    }

    throw error;
  }
};

// TOUCH SESSION
//
// Avoid updating lastActiveAt on every API request.
//
// Update at most once every 5 minutes.

const touchSessionIfNeeded = async (session, now = new Date()) => {
  if (!session?.id) {
    return;
  }

  const lastActive = session.lastActiveAt
    ? new Date(session.lastActiveAt)
    : null;

  if (
    lastActive &&
    now.getTime() - lastActive.getTime() < SESSION_ACTIVITY_WRITE_INTERVAL_MS
  ) {
    return;
  }

  try {
    await authRepository.updateSessionLastActive(session.id, now);
  } catch (error) {
    // Activity tracking must not make an otherwise valid
    // API request fail.
    console.warn("Unable to update session activity:", error?.message ?? error);
  }
};

// AUTHENTICATED SESSION
//
// JWT tells us:
//
// userId
// sessionId
//
// PostgreSQL confirms:
//
// Session exists
// Session is active
// Session belongs to that User
//
// A cryptographically valid JWT alone is NOT sufficient.

const getAuthenticatedSession = async ({ userId, sessionId }) => {
  if (!userId || !sessionId) {
    throw invalidSessionError();
  }

  const session = await authRepository.findActiveSessionById(sessionId);

  if (!session) {
    throw invalidSessionError();
  }

  // Critical authorization boundary.
  if (session.userId !== userId) {
    throw invalidSessionError();
  }

  await touchSessionIfNeeded(session);

  return session;
};

// LOGOUT CURRENT SESSION

const logoutSession = async ({ userId, sessionId }) => {
  if (!userId || !sessionId) {
    throw invalidSessionError();
  }

  const session = await authRepository.findSessionById(sessionId);

  if (!session || session.userId !== userId) {
    // Do not reveal whether another user's Session exists.
    throw invalidSessionError();
  }

  await Promise.all([
    authRepository.revokeSession({
      sessionId,

      reason: "LOGOUT",
    }),

    authRepository.revokeSessionRefreshTokens({
      sessionId,
    }),
  ]);

  return {
    success: true,

    sessionId,
  };
};

// LOGOUT ALL SESSIONS
//
// Used for:
//
// Sign out everywhere
// account compromise
// MFA reset
// future identity-provider security events

const logoutAllSessions = async ({ userId }) => {
  if (!userId) {
    throw createAuthError("Authenticated user is required.", {
      statusCode: 401,
      code: "USER_REQUIRED",
    });
  }

  const sessions = await authRepository.findSessionsByUserId(userId);

  const now = new Date();

  const activeSessionIds = sessions
    .filter(
      (session) => !session.revokedAt && !isExpired(session.expiresAt, now),
    )
    .map((session) => session.id);

  // Revoke every non-revoked server-side Session.
  await authRepository.revokeAllUserSessions({
    userId,

    reason: "LOGOUT_ALL",
  });

  // Revoke refresh-token chains for every Session that
  // still had an active login.
  await Promise.all(
    activeSessionIds.map((sessionId) =>
      authRepository.revokeSessionRefreshTokens({
        sessionId,
      }),
    ),
  );

  return {
    success: true,

    revokedSessionCount: activeSessionIds.length,
  };
};

// LIST USER SESSIONS

const getUserSessions = async ({ userId }) => {
  if (!userId) {
    throw createAuthError("Authenticated user is required.", {
      statusCode: 401,
      code: "USER_REQUIRED",
    });
  }

  const sessions = await authRepository.findSessionsByUserId(userId);

  const now = new Date();

  return sessions.map((session) => ({
    ...toPublicSession(session),

    active: !session.revokedAt && !isExpired(session.expiresAt, now),
  }));
};

// VERIFY ACCESS TOKEN + SERVER SESSION

const authenticateAccessToken = async (accessToken) => {
  const claims = await tokenService.verifyAccessToken(accessToken);

  const session = await getAuthenticatedSession({
    userId: claims.userId,

    sessionId: claims.sessionId,
  });

  return {
    claims,

    session,

    user: session.user,
  };
};

// EXPORT

const sessionService = {
  createSession,

  refreshSession,

  authenticateAccessToken,

  getAuthenticatedSession,

  logoutSession,

  logoutAllSessions,

  getUserSessions,
};

export default sessionService;
