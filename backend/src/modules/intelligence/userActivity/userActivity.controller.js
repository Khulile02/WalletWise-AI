// WALLETWISE USER ACTIVITY CONTROLLER
//
// Responsibilities:
//
// 1. Accept genuine user-behaviour events.
// 2. Read authenticated User context.
// 3. Read authenticated Workspace context.
// 4. Validate public activity input.
// 5. Never accept userId/workspaceId from frontend.
// 6. Prevent frontend from fabricating trusted events.
// 7. Expose activity history and summaries.
//
// IMPORTANT:
//
// PUBLIC CLIENT MAY RECORD:
//
// - SUGGESTION_VIEWED
// - DOMAIN_VIEWED
// - QUICK_ACTION_USED
// - COACH_USED
//
// PUBLIC CLIENT MAY NOT RECORD:
//
// - SUGGESTION_APPLIED
// - SUGGESTION_DISMISSED
// - SUGGESTION_SNOOZED
//
// Those lifecycle events must come from trusted backend
// operations.

import { z, ZodError } from "zod";

import userActivityService from "./userActivity.service.js";

// ENUMS

// Events the browser/app is allowed to send directly.
const publicActivityTypeSchema = z.enum([
  "SUGGESTION_VIEWED",
  "DOMAIN_VIEWED",
  "QUICK_ACTION_USED",
  "COACH_USED",
]);

// All events may be queried.
const activityTypeSchema = z.enum([
  "SUGGESTION_VIEWED",
  "SUGGESTION_APPLIED",
  "SUGGESTION_DISMISSED",
  "SUGGESTION_SNOOZED",
  "QUICK_ACTION_USED",
  "DOMAIN_VIEWED",
  "COACH_USED",
]);

const actionTypeSchema = z.enum([
  "RESOLVE_IMPORT_ROW",

  "CREATE_BILL",
  "UPDATE_BILL",
  "SET_CATEGORY_BUDGET",
  "UPDATE_GOAL_CONTRIBUTION",
  "UPDATE_DEBT_PAYMENT",

  "OPEN_COACH",
  "OPEN_BUDGET",
  "OPEN_BILLS",
  "OPEN_DEBTS",
  "ADD_EXPENSE",

  "NONE",
]);

const surfaceSchema = z.enum([
  "IMPORT_REVIEW",
  "INSIGHTS_FEED",
  "HOME_QUICK_ACTION",
  "COACH",
]);

// RECORD ACTIVITY
//
// POST /user-activity
//
// Examples:
//
// Suggestion genuinely became visible:
//
// {
//   "type": "SUGGESTION_VIEWED",
//   "suggestionId": "<uuid>"
// }
//
// User directly opened Debts:
//
// {
//   "type": "DOMAIN_VIEWED",
//   "actionType": "OPEN_DEBTS"
// }
//
// Homepage chip:
//
// {
//   "type": "QUICK_ACTION_USED",
//   "actionType": "ADD_EXPENSE",
//   "surface": "HOME_QUICK_ACTION"
// }
//
// Coach:
//
// {
//   "type": "COACH_USED"
// }

const recordActivitySchema = z
  .object({
    type: publicActivityTypeSchema,

    suggestionId: z.string().uuid().optional().nullable(),

    actionType: actionTypeSchema.optional().nullable(),

    surface: surfaceSchema.optional().nullable(),

    entityType: z.string().trim().min(1).max(64).optional().nullable(),

    entityId: z.string().trim().min(1).max(200).optional().nullable(),

    metadata: z.record(z.string(), z.unknown()).optional().nullable(),
  })
  .superRefine((value, context) => {
    // ==============================================
    // SUGGESTION VIEW
    // ==============================================

    if (value.type === "SUGGESTION_VIEWED" && !value.suggestionId) {
      context.addIssue({
        code: "custom",

        path: ["suggestionId"],

        message: "suggestionId is required when recording a Suggestion view.",
      });
    }

    // ==============================================
    // DOMAIN VIEW
    // ==============================================

    if (value.type === "DOMAIN_VIEWED" && !value.actionType) {
      context.addIssue({
        code: "custom",

        path: ["actionType"],

        message: "actionType is required when recording a domain view.",
      });
    }

    // ==============================================
    // QUICK ACTION
    // ==============================================

    if (value.type === "QUICK_ACTION_USED" && !value.actionType) {
      context.addIssue({
        code: "custom",

        path: ["actionType"],

        message: "actionType is required when recording a Quick Action.",
      });
    }
  });

// RECENT ACTIVITY QUERY
//
// GET /user-activity
//
// Examples:
//
// ?limit=50
//
// ?type=SUGGESTION_DISMISSED
//
// ?actionType=OPEN_DEBTS
//
// ?since=2026-10-01

const recentActivityQuerySchema = z.object({
  type: activityTypeSchema.optional(),

  actionType: actionTypeSchema.optional(),

  surface: surfaceSchema.optional(),

  suggestionId: z.string().uuid().optional(),

  entityType: z.string().trim().min(1).max(64).optional(),

  entityId: z.string().trim().min(1).max(200).optional(),

  since: z.string().trim().min(1).optional(),

  until: z.string().trim().min(1).optional(),

  limit: z.coerce.number().int().min(1).max(500).default(100),
});

// SUMMARY QUERY
//
// GET /user-activity/summary
//
// ?lookbackDays=30

const activitySummaryQuerySchema = z.object({
  lookbackDays: z.coerce.number().int().min(1).max(365).default(30),
});

// SUGGESTION HISTORY PARAMS
//
// GET /user-activity/suggestions/:suggestionId

const suggestionHistoryParamSchema = z.object({
  suggestionId: z.string().uuid(),
});

const suggestionHistoryQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

// WORKSPACE
//
// Authentication middleware may expose Workspace context
// through req.auth.workspaceId.
//
// Legacy/dev middleware may expose it through
// req.workspaceId.
//
// Prefer authenticated context first.
// Never accept workspaceId from body/query/params.

const getWorkspaceId = (req) => {
  const workspaceId = req.auth?.workspaceId ?? req.workspaceId ?? null;

  if (!workspaceId) {
    const error = new Error("Workspace context is required.");

    error.statusCode = 401;

    throw error;
  }

  return workspaceId;
};

// USER
//
// Authentication middleware should already have verified
// identity.
//
// Never accept userId from body/query/params.

const getUserId = (req) => {
  const userId = req.auth?.userId ?? req.user?.id ?? null;

  if (!userId) {
    const error = new Error("Authenticated user context is required.");

    error.statusCode = 401;

    throw error;
  }

  return userId;
};

// ERROR HANDLER

const handleUserActivityError = (
  error,
  res,
  fallbackMessage = "Unable to process User Activity request.",
) => {
  // ====================================================
  // VALIDATION
  // ====================================================

  if (error instanceof ZodError) {
    return res.status(422).json({
      success: false,

      message: "Invalid User Activity request.",

      details: error.issues.map((issue) => ({
        field: issue.path.join("."),

        message: issue.message,
      })),
    });
  }

  // ====================================================
  // EXPECTED SERVICE ERROR
  // ====================================================

  if (Number.isInteger(error?.statusCode)) {
    return res.status(error.statusCode).json({
      success: false,

      message: error.message,
    });
  }

  // ====================================================
  // UNEXPECTED
  // ====================================================

  console.error("WalletWise User Activity controller error:", error);

  return res.status(500).json({
    success: false,

    message: fallbackMessage,
  });
};

// RECORD USER ACTIVITY
//
// POST /user-activity
//
// Server supplies:
//
// workspaceId
// userId
//
// Client supplies only behavioural information.
//
// IMPORTANT:
//
// occurredAt is deliberately NOT accepted from frontend.
//
// Server time remains the authority for ranking recency.

export async function recordUserActivity(req, res) {
  try {
    const workspaceId = getWorkspaceId(req);

    const userId = getUserId(req);

    const input = recordActivitySchema.parse(req.body ?? {});

    const activity = await userActivityService.recordActivity({
      workspaceId,

      userId,

      type: input.type,

      suggestionId: input.suggestionId ?? null,

      actionType: input.actionType ?? null,

      surface: input.surface ?? null,

      entityType: input.entityType ?? null,

      entityId: input.entityId ?? null,

      metadata: input.metadata ?? null,

      // Server timestamp only.
      occurredAt: null,
    });

    return res.status(201).json({
      success: true,

      message: "User Activity recorded.",

      data: {
        activity,
      },
    });
  } catch (error) {
    return handleUserActivityError(
      error,
      res,
      "Unable to record User Activity.",
    );
  }
}

// GET RECENT ACTIVITY
//
// GET /user-activity
//
// Intended mainly for:
//
// - debugging
// - profile/personalization inspection
// - later user settings
//
// It is always scoped to:
//
// authenticated Workspace
// +
// authenticated User

export async function getRecentUserActivity(req, res) {
  try {
    const workspaceId = getWorkspaceId(req);

    const userId = getUserId(req);

    const query = recentActivityQuerySchema.parse(req.query ?? {});

    const activities = await userActivityService.getRecentActivity(
      workspaceId,
      userId,
      {
        type: query.type ?? null,

        actionType: query.actionType ?? null,

        surface: query.surface ?? null,

        suggestionId: query.suggestionId ?? null,

        entityType: query.entityType ?? null,

        entityId: query.entityId ?? null,

        since: query.since ?? null,

        until: query.until ?? null,

        limit: query.limit,
      },
    );

    return res.status(200).json({
      success: true,

      data: {
        count: activities.length,

        activities,
      },
    });
  } catch (error) {
    return handleUserActivityError(error, res, "Unable to load User Activity.");
  }
}

// GET USER ACTIVITY SUMMARY
//
// GET /user-activity/summary
//
// Example:
//
// GET /user-activity/summary?lookbackDays=30
//
// Output contains:
//
// - Suggestion interaction counts
// - Quick Action usage
// - Coach usage
// - domain relevance
// - entity relevance
// - top actions
//
// This is the same behavioral context consumed by the
// personalized Suggestion feed.

export async function getUserActivitySummary(req, res) {
  try {
    const workspaceId = getWorkspaceId(req);

    const userId = getUserId(req);

    const query = activitySummaryQuerySchema.parse(req.query ?? {});

    const summary = await userActivityService.getActivitySummary(
      workspaceId,
      userId,
      {
        lookbackDays: query.lookbackDays,
      },
    );

    return res.status(200).json({
      success: true,

      data: {
        summary,
      },
    });
  } catch (error) {
    return handleUserActivityError(
      error,
      res,
      "Unable to build User Activity summary.",
    );
  }
}

// GET SUGGESTION ACTIVITY HISTORY
//
// GET /user-activity/suggestions/:suggestionId
//
// Example:
//
// [
//   SUGGESTION_VIEWED,
//   SUGGESTION_VIEWED,
//   SUGGESTION_DISMISSED
// ]
//
// Later this can drive:
//
// - repetition suppression
// - UI history
// - explanation

export async function getSuggestionActivityHistory(req, res) {
  try {
    const workspaceId = getWorkspaceId(req);

    const userId = getUserId(req);

    const { suggestionId } = suggestionHistoryParamSchema.parse(req.params);

    const query = suggestionHistoryQuerySchema.parse(req.query ?? {});

    const activities = await userActivityService.getSuggestionActivityHistory(
      workspaceId,
      userId,
      suggestionId,
      {
        limit: query.limit,
      },
    );

    return res.status(200).json({
      success: true,

      data: {
        suggestionId,

        count: activities.length,

        activities,
      },
    });
  } catch (error) {
    return handleUserActivityError(
      error,
      res,
      "Unable to load Suggestion activity history.",
    );
  }
}
