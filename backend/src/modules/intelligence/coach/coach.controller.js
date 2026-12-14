import authService from "../../platform/auth/auth.service.js";

import coachService from "./coach.service.js";

import { coachMessageSchema } from "./coach.validation.js";

// STATUS

export const getCoachStatus = async (req, res, next) => {
  try {
    const status = coachService.getCoachStatus();

    return res.status(200).json({
      success: true,

      data: status,
    });
  } catch (error) {
    return next(error);
  }
};

// AUTHENTICATED USER
//
// Do not depend on req.user containing the full profile.
//
// Authentication gives us trusted:
//
// req.auth.userId
// req.auth.sessionId
//
// We then load the current User from PostgreSQL through
// the existing Auth service.
//
// This guarantees the Coach receives the latest:
//
// displayName
//
// Never accept displayName/userId from req.body.

const getAuthenticatedCoachUser = async (req) => {
  const userId = req.auth?.userId ?? null;

  const sessionId = req.auth?.sessionId ?? null;

  if (!userId || !sessionId) {
    const error = new Error("Authenticated user context is required.");

    error.statusCode = 401;
    error.code = "AUTHENTICATION_REQUIRED";

    throw error;
  }

  const currentUser = await authService.getCurrentUser({
    userId,

    sessionId,

    workspaceId: req.auth?.workspaceId ?? req.workspaceId ?? null,

    workspaceRole: req.auth?.workspaceRole ?? req.workspaceRole ?? null,
  });

  if (!currentUser?.user?.id) {
    const error = new Error("Authenticated user could not be loaded.");

    error.statusCode = 401;
    error.code = "USER_NOT_FOUND";

    throw error;
  }

  return {
    userId: currentUser.user.id,

    displayName: currentUser.user.displayName ?? null,
  };
};

// MESSAGE
//
// Client supplies:
//
// {
//   message,
//   year,
//   month,
//   history,
//   scenario
// }
//
// Server supplies trusted:
//
// userId
// displayName
// workspaceId
//
// The frontend must never provide those trusted values.

export const sendCoachMessage = async (req, res, next) => {
  try {
    // --------------------------------------------------
    // VALIDATE CLIENT MESSAGE
    // --------------------------------------------------

    const coachData = coachMessageSchema.parse(req.body);

    // --------------------------------------------------
    // LOAD TRUSTED USER PROFILE
    // --------------------------------------------------

    const authenticatedUser = await getAuthenticatedCoachUser(req);

    // --------------------------------------------------
    // WORKSPACE
    // --------------------------------------------------

    const workspaceId = req.auth?.workspaceId ?? req.workspaceId ?? null;

    if (!workspaceId) {
      const error = new Error("Workspace context is required.");

      error.statusCode = 401;
      error.code = "WORKSPACE_REQUIRED";

      throw error;
    }

    // --------------------------------------------------
    // COACH
    // --------------------------------------------------

    const result = await coachService.askCoach(
      workspaceId,

      coachData,

      authenticatedUser,
    );

    return res.status(200).json({
      success: true,

      data: result,
    });
  } catch (error) {
    return next(error);
  }
};
