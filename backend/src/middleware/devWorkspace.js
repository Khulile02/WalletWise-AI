// DEVELOPMENT WORKSPACE MIDDLEWARE
//
// Legacy/development helper.
//
// This middleware exists only to support routes/tests that
// have not yet migrated fully to authenticated workspace
// resolution.
//
// Production routes must obtain workspace context from:
//
// authenticate.js
//      ↓
// WorkspaceMember records
//      ↓
// req.workspaceId
//
// DEV_WORKSPACE_ID must never become an authorization
// mechanism.

// ERROR

const createDevWorkspaceError = (
  message,
  { statusCode = 500, code = "DEV_WORKSPACE_ERROR" } = {},
) => {
  const error = new Error(message);

  error.statusCode = statusCode;

  error.code = code;

  return error;
};

// UUID

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

// DEVELOPMENT WORKSPACE

const devWorkspace = (req, res, next) => {
  try {
    // ==================================================
    // NEVER OVERRIDE REAL AUTHENTICATION
    //
    // authenticate.js may already have resolved the
    // user's actual workspace from WorkspaceMember.
    // ==================================================

    if (req.workspaceId) {
      return next();
    }

    // ==================================================
    // PRODUCTION GUARD
    //
    // DEV_WORKSPACE_ID must never grant workspace access
    // in production.
    // ==================================================

    if (process.env.NODE_ENV === "production") {
      throw createDevWorkspaceError(
        "Development workspace middleware is disabled in production.",
        {
          statusCode: 500,
          code: "DEV_WORKSPACE_DISABLED",
        },
      );
    }

    // ==================================================
    // CONFIGURATION
    // ==================================================

    const workspaceId = String(process.env.DEV_WORKSPACE_ID ?? "").trim();

    if (!workspaceId) {
      throw createDevWorkspaceError("DEV_WORKSPACE_ID is not configured.", {
        code: "DEV_WORKSPACE_NOT_CONFIGURED",
      });
    }

    if (!UUID_PATTERN.test(workspaceId)) {
      throw createDevWorkspaceError("DEV_WORKSPACE_ID must be a valid UUID.", {
        code: "INVALID_DEV_WORKSPACE_ID",
      });
    }

    // ==================================================
    // LEGACY REQUEST CONTRACT
    //
    // Existing finance modules may still depend on:
    //
    // req.workspaceId
    //
    // Do not create fake req.auth or req.workspace data.
    // This middleware is not authentication.
    // ==================================================

    req.workspaceId = workspaceId;

    return next();
  } catch (error) {
    return next(error);
  }
};

export default devWorkspace;
