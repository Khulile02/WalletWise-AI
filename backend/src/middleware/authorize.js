//
// WALLETWISE WORKSPACE AUTHORIZATION
//
// Development:
// Workspace role checks can be temporarily disabled.
//
// Production:
// Authorization is ALWAYS enforced.
//
// IMPORTANT:
// This file does not disable JWT authentication.
// authenticate.js still validates access tokens.
//

// ======================================================
// DEVELOPMENT CONFIGURATION
// ======================================================

const isAuthorizationDisabled = () => {
  return (
    process.env.NODE_ENV === "development" &&
    process.env.DEV_DISABLE_WORKSPACE_AUTHORIZATION === "true"
  );
};

// ======================================================
// ERROR HELPER
// ======================================================

const createAuthorizationError = (
  message,
  { statusCode = 403, code = "FORBIDDEN" } = {},
) => {
  const error = new Error(message);

  error.statusCode = statusCode;
  error.code = code;

  return error;
};

// ======================================================
// NORMALIZE ROLE
// ======================================================

const normalizeRole = (value) => {
  if (value === undefined || value === null) {
    return null;
  }

  const role = String(value).trim().toUpperCase();

  return role || null;
};

// ======================================================
// NORMALIZE ALLOWED ROLES
// ======================================================

const normalizeAllowedRoles = (values) => {
  const flattened = values.flat(Infinity);

  const roles = flattened.map(normalizeRole).filter(Boolean);

  return [...new Set(roles)];
};

// ======================================================
// REQUIRE AUTHENTICATED CONTEXT
//
// Authentication is NEVER bypassed here.
// ======================================================

const requireAuthenticatedContext = (req) => {
  if (!req.auth?.userId || !req.auth?.sessionId) {
    throw createAuthorizationError("Authentication is required.", {
      statusCode: 401,
      code: "AUTHENTICATION_REQUIRED",
    });
  }

  return req.auth;
};

// ======================================================
// REQUIRE WORKSPACE CONTEXT
// ======================================================

const requireWorkspaceContext = (req, { enforceRole = true } = {}) => {
  const auth = requireAuthenticatedContext(req);

  if (!auth.workspaceId) {
    throw createAuthorizationError("A workspace is required for this action.", {
      statusCode: 403,
      code: "WORKSPACE_REQUIRED",
    });
  }

  const workspaceRole = normalizeRole(auth.workspaceRole);

  if (enforceRole && !workspaceRole) {
    throw createAuthorizationError(
      "Workspace access is not available for this user.",
      {
        statusCode: 403,
        code: "WORKSPACE_ACCESS_DENIED",
      },
    );
  }

  return {
    ...auth,
    workspaceRole,
  };
};

// ======================================================
// AUTHORIZE WORKSPACE ROLE
//
// Example:
// authorize("OWNER", "ADMIN")
//
// In development, the role check can be disabled.
// Authentication and workspace context remain required.
// ======================================================

export const authorize = (...allowedRoleValues) => {
  const allowedRoles = normalizeAllowedRoles(allowedRoleValues);

  if (allowedRoles.length === 0) {
    throw new Error(
      "authorize() requires at least one allowed workspace role.",
    );
  }

  const allowedRoleSet = new Set(allowedRoles);

  return (req, res, next) => {
    try {
      const bypassRoleCheck = isAuthorizationDisabled();

      const auth = requireWorkspaceContext(req, {
        enforceRole: !bypassRoleCheck,
      });

      // ============================================
      // DEVELOPMENT-ONLY ROLE BYPASS
      // ============================================

      if (bypassRoleCheck) {
        return next();
      }

      // ============================================
      // NORMAL ROLE AUTHORIZATION
      // ============================================

      if (!allowedRoleSet.has(auth.workspaceRole)) {
        throw createAuthorizationError(
          "You do not have permission to perform this action.",
          {
            statusCode: 403,
            code: "INSUFFICIENT_WORKSPACE_ROLE",
          },
        );
      }

      return next();
    } catch (error) {
      return next(error);
    }
  };
};

// ======================================================
// REQUIRE WORKSPACE MEMBER
//
// Development mode can skip the role requirement,
// but authenticated identity and workspace are
// still required.
// ======================================================

export const requireWorkspaceMember = (req, res, next) => {
  try {
    requireWorkspaceContext(req, {
      enforceRole: !isAuthorizationDisabled(),
    });

    return next();
  } catch (error) {
    return next(error);
  }
};

// ======================================================
// REQUIRE AUTHENTICATED USER
//
// Always requires a valid authenticated session.
// ======================================================

export const requireAuthenticatedUser = (req, res, next) => {
  try {
    requireAuthenticatedContext(req);

    return next();
  } catch (error) {
    return next(error);
  }
};

// ======================================================
// EXPORT
// ======================================================

export default authorize;
