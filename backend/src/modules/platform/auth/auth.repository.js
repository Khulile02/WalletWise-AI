import prisma from "../../../config/database.js";

// USER

const findUserById = async (userId) => {
  return prisma.user.findUnique({
    where: {
      id: userId,
    },

    select: {
      id: true,
      email: true,
      displayName: true,
      createdAt: true,
      updatedAt: true,

      memberships: {
        select: {
          id: true,
          workspaceId: true,
          role: true,

          workspace: {
            select: {
              id: true,
              name: true,
            },
          },
        },
      },
    },
  });
};

const findUserByEmail = async (email) => {
  return prisma.user.findUnique({
    where: {
      email,
    },

    select: {
      id: true,
      email: true,
      displayName: true,
      createdAt: true,
      updatedAt: true,

      memberships: {
        select: {
          id: true,
          workspaceId: true,
          role: true,

          workspace: {
            select: {
              id: true,
              name: true,
            },
          },
        },
      },
    },
  });
};

// UPDATE USER DISPLAY NAME

const updateUserDisplayName = async ({ userId, displayName }) => {
  return prisma.user.update({
    where: {
      id: userId,
    },

    data: {
      displayName,
    },

    select: {
      id: true,
      email: true,
      displayName: true,
      createdAt: true,
      updatedAt: true,
    },
  });
};

// CREATE SESSION

const createSession = async ({
  userId,

  ipAddress = null,
  userAgent = null,

  expiresAt,
}) => {
  return prisma.session.create({
    data: {
      userId,

      ipAddress,
      userAgent,

      expiresAt,
    },

    select: {
      id: true,

      userId: true,

      // Device is attached immediately after session
      // creation by device.service.js.
      deviceId: true,

      ipAddress: true,
      userAgent: true,

      createdAt: true,
      lastActiveAt: true,
      expiresAt: true,

      revokedAt: true,
      revokeReason: true,
    },
  });
};

// FIND SESSION

const findSessionById = async (sessionId) => {
  return prisma.session.findUnique({
    where: {
      id: sessionId,
    },

    include: {
      user: {
        select: {
          id: true,
          email: true,
          displayName: true,

          memberships: {
            select: {
              workspaceId: true,
              role: true,

              workspace: {
                select: {
                  id: true,
                  name: true,
                },
              },
            },
          },
        },
      },
    },
  });
};

// ACTIVE SESSION
//
// Excludes:
//
// - revoked sessions
// - expired sessions
//
// Used by authenticate.js through session.service.js.
//
// A valid JWT alone is not enough.

const findActiveSessionById = async (sessionId, now = new Date()) => {
  return prisma.session.findFirst({
    where: {
      id: sessionId,

      revokedAt: null,

      expiresAt: {
        gt: now,
      },
    },

    include: {
      user: {
        select: {
          id: true,
          email: true,
          displayName: true,

          memberships: {
            select: {
              workspaceId: true,
              role: true,

              workspace: {
                select: {
                  id: true,
                  name: true,
                },
              },
            },
          },
        },
      },
    },
  });
};

// TOUCH SESSION

const updateSessionLastActive = async (
  sessionId,
  lastActiveAt = new Date(),
) => {
  return prisma.session.update({
    where: {
      id: sessionId,
    },

    data: {
      lastActiveAt,
    },

    select: {
      id: true,
      lastActiveAt: true,
    },
  });
};

// REVOKE SESSION

const revokeSession = async ({
  sessionId,

  reason = "LOGOUT",

  revokedAt = new Date(),
}) => {
  return prisma.session.updateMany({
    where: {
      id: sessionId,

      revokedAt: null,
    },

    data: {
      revokedAt,

      revokeReason: reason,
    },
  });
};

// REVOKE ALL USER SESSIONS
//
// Used for:
//
// - logout everywhere
// - account compromise
// - MFA/security reset

const revokeAllUserSessions = async ({
  userId,

  reason = "LOGOUT_ALL",

  exceptSessionId = null,

  revokedAt = new Date(),
}) => {
  const where = {
    userId,

    revokedAt: null,
  };

  if (exceptSessionId) {
    where.id = {
      not: exceptSessionId,
    };
  }

  return prisma.session.updateMany({
    where,

    data: {
      revokedAt,

      revokeReason: reason,
    },
  });
};

// LIST USER SESSIONS

const findSessionsByUserId = async (userId) => {
  return prisma.session.findMany({
    where: {
      userId,
    },

    select: {
      id: true,

      userId: true,

      // Required by device/session security screens and
      // audit logging.
      deviceId: true,

      ipAddress: true,
      userAgent: true,

      createdAt: true,
      lastActiveAt: true,
      expiresAt: true,

      revokedAt: true,
      revokeReason: true,
    },

    orderBy: {
      lastActiveAt: "desc",
    },
  });
};

// CREATE REFRESH TOKEN
//
// Only the HASH is stored.
//
// Never store the raw refresh token.

const createRefreshToken = async ({
  sessionId,

  tokenHash,

  familyId,

  expiresAt,
}) => {
  return prisma.refreshToken.create({
    data: {
      sessionId,

      tokenHash,

      familyId,

      expiresAt,
    },

    // Do not return tokenHash to callers.
    select: {
      id: true,

      sessionId: true,

      familyId: true,

      createdAt: true,
      expiresAt: true,

      usedAt: true,
      revokedAt: true,
    },
  });
};

// FIND REFRESH TOKEN
//
// Caller supplies SHA-256 hash.
//
// Raw refresh tokens never reach Prisma.

const findRefreshTokenByHash = async (tokenHash) => {
  return prisma.refreshToken.findUnique({
    where: {
      tokenHash,
    },

    include: {
      session: {
        include: {
          user: {
            select: {
              id: true,
              email: true,
              displayName: true,

              memberships: {
                select: {
                  workspaceId: true,
                  role: true,

                  workspace: {
                    select: {
                      id: true,
                      name: true,
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
  });
};

// CONSUME REFRESH TOKEN
//
// Atomic one-time-use operation.
//
// Successful first use:
//
// count = 1
//
// Concurrent/replayed use:
//
// count = 0

const consumeRefreshToken = async ({
  tokenId,

  now = new Date(),
}) => {
  return prisma.refreshToken.updateMany({
    where: {
      id: tokenId,

      usedAt: null,

      revokedAt: null,

      expiresAt: {
        gt: now,
      },
    },

    data: {
      usedAt: now,
    },
  });
};

// REVOKE ONE REFRESH TOKEN

const revokeRefreshToken = async ({
  tokenId,

  revokedAt = new Date(),
}) => {
  return prisma.refreshToken.updateMany({
    where: {
      id: tokenId,

      revokedAt: null,
    },

    data: {
      revokedAt,
    },
  });
};

// REVOKE TOKEN FAMILY
//
// Used when refresh-token reuse is detected.

const revokeRefreshTokenFamily = async ({
  familyId,

  revokedAt = new Date(),
}) => {
  return prisma.refreshToken.updateMany({
    where: {
      familyId,

      revokedAt: null,
    },

    data: {
      revokedAt,
    },
  });
};

// REVOKE SESSION REFRESH TOKENS
//
// Used during:
//
// - logout
// - session revocation
// - token reuse
// - failed refresh rotation

const revokeSessionRefreshTokens = async ({
  sessionId,

  revokedAt = new Date(),
}) => {
  return prisma.refreshToken.updateMany({
    where: {
      sessionId,

      revokedAt: null,
    },

    data: {
      revokedAt,
    },
  });
};

// DELETE EXPIRED REFRESH TOKENS
//
// For a future cleanup/background job.
//
// Do not run during normal authentication requests.

const deleteExpiredRefreshTokens = async ({ before = new Date() } = {}) => {
  return prisma.refreshToken.deleteMany({
    where: {
      expiresAt: {
        lt: before,
      },
    },
  });
};

// EXPORT

const authRepository = {
  // User
  findUserById,
  findUserByEmail,
  updateUserDisplayName,

  // Session
  createSession,

  findSessionById,
  findActiveSessionById,

  updateSessionLastActive,

  revokeSession,
  revokeAllUserSessions,

  findSessionsByUserId,

  // Refresh token
  createRefreshToken,

  findRefreshTokenByHash,

  consumeRefreshToken,

  revokeRefreshToken,

  revokeRefreshTokenFamily,

  revokeSessionRefreshTokens,

  deleteExpiredRefreshTokens,
};

export default authRepository;
