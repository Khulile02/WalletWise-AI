import { randomUUID } from "node:crypto";

import prisma from "../config/database.js";

import sessionService from "../modules/platform/auth/session.service.js";

// ======================================================
// WALLETWISE AUTHENTICATION
//
// Normal mode:
// JWT + database Session + workspace membership.
//
// Local development bypass:
// Loads an explicitly configured test user and workspace.
//
// The bypass is NEVER enabled in production.
// ======================================================

// ======================================================
// DEVELOPMENT CONFIGURATION
// ======================================================

const LOCAL_DEV_SESSION_ID = randomUUID();

const isLoopbackRequest = (req) => {
  const remoteAddress =
    req.socket?.remoteAddress ?? req.connection?.remoteAddress ?? "";

  return (
    remoteAddress === "127.0.0.1" ||
    remoteAddress === "::1" ||
    remoteAddress === "::ffff:127.0.0.1"
  );
};

const isDevelopmentBypassEnabled = (req) => {
  return (
    process.env.NODE_ENV === "development" &&
    process.env.DEV_DISABLE_AUTHENTICATION === "true" &&
    isLoopbackRequest(req)
  );
};

// ======================================================
// AUTH ERROR
// ======================================================

const createAuthError = (
  message,
  { statusCode = 401, code = "UNAUTHORIZED" } = {},
) => {
  const error = new Error(message);

  error.statusCode = statusCode;
  error.code = code;

  return error;
};

// ======================================================
// BEARER TOKEN
// ======================================================

const getBearerToken = (req) => {
  const authorization = req.headers?.authorization;

  if (!authorization || typeof authorization !== "string") {
    return null;
  }

  const parts = authorization.trim().split(/\s+/);

  if (parts.length !== 2 || parts[0].toLowerCase() !== "bearer") {
    return null;
  }

  return parts[1]?.trim() || null;
};

// ======================================================
// NORMALIZE MEMBERSHIPS
// ======================================================

const normalizeMemberships = (user) => {
  return (user?.memberships ?? []).map((membership) => ({
    workspaceId: membership.workspaceId,

    role: membership.role,

    workspace: membership.workspace
      ? {
          id: membership.workspace.id,
          name: membership.workspace.name,
        }
      : null,
  }));
};

// ======================================================
// RESOLVE WORKSPACE
//
// A request header may select a workspace.
// It never grants membership.
//
// Development bypass also requires real membership.
// ======================================================

const resolveWorkspace = (
  req,
  memberships,
  { forcedWorkspaceId = null } = {},
) => {
  const rawHeaderWorkspaceId = req.headers?.["x-workspace-id"] ?? null;

  const headerWorkspaceId = rawHeaderWorkspaceId
    ? String(rawHeaderWorkspaceId).trim()
    : null;

  // Prevent a development request from silently
  // selecting a different workspace.

  if (
    forcedWorkspaceId &&
    headerWorkspaceId &&
    headerWorkspaceId !== forcedWorkspaceId
  ) {
    throw createAuthError(
      "The requested workspace does not match the configured development workspace.",
      {
        statusCode: 403,
        code: "WORKSPACE_MISMATCH",
      },
    );
  }

  const requestedWorkspaceId =
    forcedWorkspaceId ?? headerWorkspaceId ?? req.workspaceId ?? null;

  if (requestedWorkspaceId) {
    const membership = memberships.find(
      (item) => item.workspaceId === requestedWorkspaceId,
    );

    if (!membership) {
      throw createAuthError("You do not have access to this workspace.", {
        statusCode: 403,
        code: "WORKSPACE_ACCESS_DENIED",
      });
    }

    return membership;
  }

  if (memberships.length === 1) {
    return memberships[0];
  }

  if (memberships.length === 0) {
    throw createAuthError(
      "No WalletWise workspace is available for this user.",
      {
        statusCode: 403,
        code: "WORKSPACE_NOT_AVAILABLE",
      },
    );
  }

  throw createAuthError("A workspace must be selected for this request.", {
    statusCode: 400,
    code: "WORKSPACE_REQUIRED",
  });
};

// ======================================================
// ATTACH AUTH CONTEXT
// ======================================================

const attachAuthContext = (
  req,
  authentication,
  { forcedWorkspaceId = null, developmentBypass = false } = {},
) => {
  if (
    !authentication?.claims ||
    !authentication?.session ||
    !authentication?.user
  ) {
    throw createAuthError("Authentication context is invalid.", {
      statusCode: 401,
      code: "INVALID_AUTH_CONTEXT",
    });
  }

  const { claims, session, user } = authentication;

  const memberships = normalizeMemberships(user);

  const membership = resolveWorkspace(req, memberships, {
    forcedWorkspaceId,
  });

  // ====================================================
  // AUTH CONTEXT
  // ====================================================

  req.auth = {
    userId: user.id,

    sessionId: session.id,

    deviceId: session.deviceId ?? null,

    tokenId: claims.tokenId ?? null,

    workspaceId: membership.workspaceId,

    workspaceRole: membership.role,

    memberships,

    developmentBypass,
  };

  // ====================================================
  // USER
  // ====================================================

  req.user = {
    id: user.id,
    email: user.email,
  };

  // ====================================================
  // SESSION
  // ====================================================

  req.session = {
    id: session.id,

    deviceId: session.deviceId ?? null,

    createdAt: session.createdAt,

    lastActiveAt: session.lastActiveAt,

    expiresAt: session.expiresAt,

    ipAddress: session.ipAddress ?? null,

    userAgent: session.userAgent ?? null,

    developmentBypass,
  };

  // ====================================================
  // WORKSPACE
  // ====================================================

  req.workspaceId = membership.workspaceId;

  req.workspace = {
    id: membership.workspaceId,

    name: membership.workspace?.name ?? null,

    role: membership.role,
  };
};

// ======================================================
// LOCAL DEVELOPMENT AUTHENTICATION
//
// Uses the actual test User and WorkspaceMember records.
//
// No arbitrary user or workspace is selected.
//
// If no active Session exists, an in-memory development
// session identifier is used. It is not a real Session
// row and must not be used for session-management APIs.
// ======================================================

const buildDevelopmentAuthentication = async (req) => {
  const userId = String(process.env.DEV_AUTH_USER_ID ?? "").trim();

  const workspaceId = String(process.env.DEV_AUTH_WORKSPACE_ID ?? "").trim();

  if (!userId || !workspaceId) {
    throw createAuthError(
      "Set DEV_AUTH_USER_ID and DEV_AUTH_WORKSPACE_ID in the backend environment.",
      {
        statusCode: 500,
        code: "DEV_AUTH_NOT_CONFIGURED",
      },
    );
  }

  const user = await prisma.user.findUnique({
    where: {
      id: userId,
    },

    include: {
      memberships: {
        include: {
          workspace: true,
        },
      },
    },
  });

  if (!user) {
    throw createAuthError("Configured development user was not found.", {
      statusCode: 401,
      code: "DEV_USER_NOT_FOUND",
    });
  }

  const membership = user.memberships.find(
    (item) => item.workspaceId === workspaceId,
  );

  if (!membership) {
    throw createAuthError(
      "The development user does not belong to the configured workspace.",
      {
        statusCode: 403,
        code: "DEV_WORKSPACE_ACCESS_DENIED",
      },
    );
  }

  // Prefer a real existing active session when one
  // is available, but don't require an access token.

  const activeSession = await prisma.session.findFirst({
    where: {
      userId: user.id,

      revokedAt: null,

      expiresAt: {
        gt: new Date(),
      },
    },

    orderBy: {
      lastActiveAt: "desc",
    },
  });

  const now = new Date();

  const session = activeSession ?? {
    id: LOCAL_DEV_SESSION_ID,

    userId: user.id,

    deviceId: null,

    createdAt: now,

    lastActiveAt: now,

    expiresAt: new Date(now.getTime() + 8 * 60 * 60 * 1000),

    ipAddress: req.socket?.remoteAddress ?? null,

    userAgent: "WalletWise Local Development",
  };

  return {
    claims: {
      tokenId: null,
    },

    session,

    user,

    workspaceId,
  };
};

// ======================================================
// AUTHENTICATE
// ======================================================

export const authenticate = async (req, res, next) => {
  try {
    // ================================================
    // DEVELOPMENT-ONLY BYPASS
    // ================================================

    if (isDevelopmentBypassEnabled(req)) {
      const authentication = await buildDevelopmentAuthentication(req);

      attachAuthContext(req, authentication, {
        forcedWorkspaceId: authentication.workspaceId,

        developmentBypass: true,
      });

      return next();
    }

    // ================================================
    // NORMAL JWT AUTHENTICATION
    // ================================================

    const accessToken = getBearerToken(req);

    if (!accessToken) {
      throw createAuthError("Authentication is required.", {
        statusCode: 401,
        code: "ACCESS_TOKEN_REQUIRED",
      });
    }

    const authentication =
      await sessionService.authenticateAccessToken(accessToken);

    attachAuthContext(req, authentication);

    return next();
  } catch (error) {
    return next(error);
  }
};

// ======================================================
// OPTIONAL AUTHENTICATION
//
// No token: anonymous.
// Invalid token: rejected.
//
// Does not use the development bypass.
// ======================================================

export const optionalAuthenticate = async (req, res, next) => {
  try {
    const accessToken = getBearerToken(req);

    if (!accessToken) {
      return next();
    }

    const authentication =
      await sessionService.authenticateAccessToken(accessToken);

    attachAuthContext(req, authentication);

    return next();
  } catch (error) {
    return next(error);
  }
};

// ======================================================
// EXPORT
// ======================================================

export default authenticate;
