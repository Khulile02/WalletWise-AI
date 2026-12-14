// WALLETWISE USER ACTIVITY ROUTES
//
// Behavioural evidence endpoints.
//
// IMPORTANT:
//
// User Activity is USER-specific.
//
// Financial data remains WORKSPACE-specific.
//
// Protected flow:
//
// Bearer Token
//      ↓
// JWT + Session verification
//      ↓
// Authenticated User
//      ↓
// Workspace membership resolution
//      ↓
// User Activity Controller
//
// Public frontend may create only:
//
// - SUGGESTION_VIEWED
// - DOMAIN_VIEWED
// - QUICK_ACTION_USED
// - COACH_USED
//
// Financial lifecycle events such as:
//
// - SUGGESTION_APPLIED
// - SUGGESTION_DISMISSED
// - SUGGESTION_SNOOZED
//
// must come from trusted backend logic.

import { Router } from "express";

import sessionService from "../../platform/auth/session.service.js";

import {
  recordUserActivity,
  getRecentUserActivity,
  getUserActivitySummary,
  getSuggestionActivityHistory,
} from "./userActivity.controller.js";

// ROUTER

const router = Router();

// ROUTE ERROR

const createRouteError = (
  message,
  statusCode = 400,
  code = "USER_ACTIVITY_ROUTE_ERROR",
) => {
  const error = new Error(message);

  error.statusCode = statusCode;
  error.code = code;

  return error;
};

// BEARER TOKEN

const getBearerToken = (req) => {
  const authorization = req.headers?.authorization;

  if (!authorization || typeof authorization !== "string") {
    return null;
  }

  const [scheme, token, ...rest] = authorization.trim().split(/\s+/);

  if (rest.length > 0 || !scheme || !token) {
    return null;
  }

  if (scheme.toLowerCase() !== "bearer") {
    return null;
  }

  return token;
};

// AUTHENTICATE USER ACTIVITY REQUEST
//
// Uses WalletWise Session Service.
//
// This verifies:
//
// JWT
// ↓
// Session ID
// ↓
// Active Session in PostgreSQL
// ↓
// Session belongs to authenticated User
//
// Then attaches:
//
// req.auth
// req.user
// req.session

const authenticateUserActivityRequest = async (req, res, next) => {
  try {
    const token = getBearerToken(req);

    if (!token) {
      throw createRouteError(
        "Authentication is required.",
        401,
        "AUTHENTICATION_REQUIRED",
      );
    }

    const result = await sessionService.authenticateAccessToken(token);

    const user = result?.user ?? result?.session?.user ?? null;

    const session = result?.session ?? null;

    if (!user?.id || !session?.id) {
      throw createRouteError(
        "Authentication is required.",
        401,
        "AUTHENTICATION_REQUIRED",
      );
    }

    // ==================================================
    // STANDARD AUTH CONTEXT
    // ==================================================

    req.auth = {
      ...(req.auth ?? {}),

      userId: user.id,

      sessionId: session.id,

      deviceId: session.deviceId ?? null,
    };

    // Compatibility properties used throughout
    // WalletWise.

    req.user = user;
    req.session = session;

    return next();
  } catch (error) {
    return next(error);
  }
};

// MEMBERSHIPS

const getMemberships = (req) => {
  if (Array.isArray(req.user?.memberships)) {
    return req.user.memberships;
  }

  if (Array.isArray(req.session?.user?.memberships)) {
    return req.session.user.memberships;
  }

  return [];
};

// MEMBERSHIP WORKSPACE ID

const getMembershipWorkspaceId = (membership) => {
  return membership?.workspaceId ?? membership?.workspace?.id ?? null;
};

// REQUESTED WORKSPACE
//
// Multi-workspace clients may send:
//
// x-workspace-id: <workspace-id>
//
// This header is NEVER trusted directly.
//
// It must match one of the authenticated User's
// Workspace memberships.

const getRequestedWorkspaceId = (req) => {
  const value = req.headers?.["x-workspace-id"];

  if (value === undefined || value === null) {
    return null;
  }

  const normalized = String(value).trim();

  return normalized || null;
};

// ATTACH WORKSPACE
//
// Modern:
//
// req.auth.workspaceId
// req.auth.workspaceRole
//
// Compatibility:
//
// req.workspaceId
// req.workspaceRole

const attachWorkspace = (req, { workspaceId, workspaceRole = null }) => {
  req.auth = {
    ...(req.auth ?? {}),

    workspaceId,

    workspaceRole,
  };

  req.workspaceId = workspaceId;
  req.workspaceRole = workspaceRole;
};

// RESOLVE USER ACTIVITY WORKSPACE
//
// Resolution order:
//
// 1. Existing trusted Workspace context
//
// 2. x-workspace-id header verified against membership
//
// 3. Automatically select only Workspace
//
// 4. Multiple Workspaces require x-workspace-id
//
// NEVER accept Workspace ID from:
//
// req.body
// req.query
// req.params

const resolveUserActivityWorkspace = (req, res, next) => {
  try {
    // ==================================================
    // EXISTING TRUSTED CONTEXT
    // ==================================================

    const existingWorkspaceId =
      req.auth?.workspaceId ?? req.workspaceId ?? null;

    if (existingWorkspaceId) {
      attachWorkspace(req, {
        workspaceId: existingWorkspaceId,

        workspaceRole: req.auth?.workspaceRole ?? req.workspaceRole ?? null,
      });

      return next();
    }

    // ==================================================
    // AUTHENTICATED USER
    // ==================================================

    const userId = req.auth?.userId ?? req.user?.id ?? null;

    if (!userId) {
      throw createRouteError(
        "Authentication is required.",
        401,
        "AUTHENTICATION_REQUIRED",
      );
    }

    // ==================================================
    // WORKSPACE MEMBERSHIPS
    // ==================================================

    const memberships = getMemberships(req);

    if (memberships.length === 0) {
      throw createRouteError(
        "The authenticated user has no Workspace membership.",
        403,
        "WORKSPACE_MEMBERSHIP_REQUIRED",
      );
    }

    // ==================================================
    // EXPLICIT WORKSPACE
    // ==================================================

    const requestedWorkspaceId = getRequestedWorkspaceId(req);

    if (requestedWorkspaceId) {
      const membership = memberships.find((candidate) => {
        const candidateId = getMembershipWorkspaceId(candidate);

        return candidateId && String(candidateId) === requestedWorkspaceId;
      });

      if (!membership) {
        throw createRouteError(
          "You do not have access to the requested Workspace.",
          403,
          "WORKSPACE_ACCESS_DENIED",
        );
      }

      const workspaceId = getMembershipWorkspaceId(membership);

      if (!workspaceId) {
        throw createRouteError(
          "Workspace membership is invalid.",
          500,
          "INVALID_WORKSPACE_MEMBERSHIP",
        );
      }

      attachWorkspace(req, {
        workspaceId,

        workspaceRole: membership.role ?? null,
      });

      return next();
    }

    // ==================================================
    // SINGLE WORKSPACE
    //
    // Current development User generally has one
    // Workspace membership.
    // ==================================================

    if (memberships.length === 1) {
      const membership = memberships[0];

      const workspaceId = getMembershipWorkspaceId(membership);

      if (!workspaceId) {
        throw createRouteError(
          "Workspace membership is invalid.",
          500,
          "INVALID_WORKSPACE_MEMBERSHIP",
        );
      }

      attachWorkspace(req, {
        workspaceId,

        workspaceRole: membership.role ?? null,
      });

      return next();
    }

    // ==================================================
    // MULTIPLE WORKSPACES
    // ==================================================

    throw createRouteError(
      "Workspace selection is required. Send the x-workspace-id header.",
      400,
      "WORKSPACE_SELECTION_REQUIRED",
    );
  } catch (error) {
    return next(error);
  }
};

// PROTECTED USER ACTIVITY PIPELINE
//
// authenticate
// ↓
// resolve Workspace
// ↓
// controller

const protectedUserActivityRoute = [
  authenticateUserActivityRequest,
  resolveUserActivityWorkspace,
];

// SUMMARY
//
// GET /user-activity/summary
//
// Example:
//
// GET /user-activity/summary?lookbackDays=30

router.get("/summary", ...protectedUserActivityRoute, getUserActivitySummary);

// SUGGESTION ACTIVITY HISTORY
//
// GET /user-activity/suggestions/:suggestionId

router.get(
  "/suggestions/:suggestionId",
  ...protectedUserActivityRoute,
  getSuggestionActivityHistory,
);

// GET RECENT ACTIVITY
//
// GET /user-activity

router.get("/", ...protectedUserActivityRoute, getRecentUserActivity);

// RECORD ACTIVITY
//
// POST /user-activity
//
// Allowed from client:
//
// SUGGESTION_VIEWED
// DOMAIN_VIEWED
// QUICK_ACTION_USED
// COACH_USED
//
// Trusted backend only:
//
// SUGGESTION_APPLIED
// SUGGESTION_DISMISSED
// SUGGESTION_SNOOZED

router.post("/", ...protectedUserActivityRoute, recordUserActivity);

// EXPORT

export default router;
