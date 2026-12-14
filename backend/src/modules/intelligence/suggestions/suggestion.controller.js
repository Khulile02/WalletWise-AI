import { z, ZodError } from "zod";

import {
  generateWalletWiseSuggestions,
  listSuggestions,
  getSuggestion,
  getImportSuggestions,
  refreshOngoingSuggestions,
  getOngoingSuggestions,
} from "./suggestion.service.js";

import {
  applySuggestion,
  dismissSuggestion,
} from "./suggestion.action.service.js";

import {
  suggestionIdSchema,
  suggestionQuerySchema,
} from "./suggestion.validation.js";

import { SuggestionServiceError } from "./pythonSuggestionsClient.js";
import userActivityService from "../userActivity/userActivity.service.js";

// ======================================================
// VALIDATION
// ======================================================

const importBatchParamSchema = z.object({
  importBatchId: z.string().uuid(),
});

const ongoingRefreshSchema = z.object({
  referenceDate: z.string().trim().min(1).nullable().optional(),
  transactionLookbackMonths: z.coerce.number().int().min(1).max(36).default(12),
  limit: z.coerce.number().int().min(1).max(50).default(8),
});

// Existing requests without year/month remain supported.
// Explicit periods require BOTH values.
const ongoingQuerySchema = z
  .object({
    status: z
      .enum([
        "PENDING",
        "ACCEPTED",
        "APPLIED",
        "DISMISSED",
        "SNOOZED",
        "EXPIRED",
      ])
      .default("PENDING"),

    limit: z.coerce.number().int().min(1).max(100).default(20),

    activityLookbackDays: z.coerce.number().int().min(1).max(365).default(30),

    year: z.coerce.number().int().min(2000).max(2200).optional(),
    month: z.coerce.number().int().min(1).max(12).optional(),
  })
  .superRefine((value, ctx) => {
    if ((value.year === undefined) !== (value.month === undefined)) {
      ctx.addIssue({
        code: "custom",
        path: [value.year === undefined ? "year" : "month"],
        message: "year and month must be provided together.",
      });
    }
  });

// ======================================================
// AUTHENTICATED CONTEXT
// ======================================================

const getWorkspaceId = (req) => {
  const workspaceId = req.workspaceId;

  if (!workspaceId) {
    const error = new Error("Workspace context is required.");
    error.statusCode = 401;
    throw error;
  }

  return workspaceId;
};

const getUserId = (req) => {
  const userId = req.user?.id ?? req.auth?.userId ?? null;

  if (!userId) {
    const error = new Error("Authenticated user context is required.");
    error.statusCode = 401;
    throw error;
  }

  return userId;
};

// ======================================================
// ERROR HANDLING
// ======================================================

const handleSuggestionError = (
  error,
  res,
  fallbackMessage = "Unable to process suggestion request.",
) => {
  if (error instanceof SuggestionServiceError) {
    return res.status(error.statusCode ?? 500).json({
      success: false,
      message: error.message,
      ...(error.details ? { details: error.details } : {}),
    });
  }

  if (error instanceof ZodError) {
    return res.status(422).json({
      success: false,
      message: "Invalid suggestion request.",
      details: error.issues.map((issue) => ({
        field: issue.path.join("."),
        message: issue.message,
      })),
    });
  }

  if (Number.isInteger(error?.statusCode)) {
    return res.status(error.statusCode).json({
      success: false,
      message: error.message,
    });
  }

  console.error("WalletWise suggestion controller error:", error);

  return res.status(500).json({
    success: false,
    message: fallbackMessage,
  });
};

// ======================================================
// USER ACTIVITY
// ======================================================

// Activity failures must not reverse a successful
// financial action.
const recordActivitySafely = async (activityOperation) => {
  try {
    await activityOperation();
  } catch (error) {
    console.warn(
      "WalletWise User Activity recording failed:",
      error?.message ?? error,
    );
  }
};

const recordNavigationActivity = async ({
  workspaceId,
  userId,
  suggestionId,
  suggestion,
}) => {
  const actionType = suggestion?.actionType ?? null;
  const sourceSurface = suggestion?.surface ?? "INSIGHTS_FEED";

  const metadata = {
    suggestionId,
    source: "SUGGESTION",
    suggestionType: suggestion?.type ?? null,
    suggestionSource: suggestion?.source ?? null,
  };

  switch (actionType) {
    case "OPEN_BUDGET":
    case "OPEN_BILLS":
    case "OPEN_DEBTS":
      await userActivityService.recordDomainView({
        workspaceId,
        userId,
        actionType,
        surface: sourceSurface,
        metadata,
      });
      return;

    case "OPEN_COACH":
      await userActivityService.recordCoachUse({
        workspaceId,
        userId,
        surface: "COACH",
        metadata: {
          ...metadata,
          sourceSurface,
        },
      });
      return;

    case "ADD_EXPENSE":
      await userActivityService.recordQuickAction({
        workspaceId,
        userId,
        actionType: "ADD_EXPENSE",
        surface: sourceSurface,
        metadata,
      });
      return;

    default:
      return;
  }
};

// ======================================================
// LEGACY PYTHON ENDPOINT
// POST /suggestions/generate
// ======================================================

export async function createSuggestions(req, res) {
  try {
    const { transactions, referenceDate } = req.body ?? {};

    const result = await generateWalletWiseSuggestions({
      transactions,
      referenceDate,
    });

    return res.status(200).json(result);
  } catch (error) {
    return handleSuggestionError(error, res, "Unable to generate suggestions.");
  }
}

// ======================================================
// REFRESH ONGOING SUGGESTIONS
// POST /suggestions/refresh
// ======================================================

// Shared workspace financial ranking.
// User Activity personalization happens during GET.
export async function refreshSuggestions(req, res) {
  try {
    const workspaceId = getWorkspaceId(req);
    const input = ongoingRefreshSchema.parse(req.body ?? {});

    const result = await refreshOngoingSuggestions(workspaceId, {
      referenceDate: input.referenceDate ?? null,
      transactionLookbackMonths: input.transactionLookbackMonths,
      limit: input.limit,
    });

    return res.status(200).json({
      success: true,
      message: "Ongoing suggestions refreshed.",
      data: result,
    });
  } catch (error) {
    return handleSuggestionError(
      error,
      res,
      "Unable to refresh ongoing suggestions.",
    );
  }
}

// ======================================================
// GET ONGOING SUGGESTIONS
// GET /suggestions/ongoing
// ======================================================

// Examples:
//
// /suggestions/ongoing
//     → current South African month
//
// /suggestions/ongoing?year=2026&month=9
//     → September 2026
//
// /suggestions/ongoing?year=2026&month=9&limit=6
//     → September 2026, maximum six results
//
// The period belongs to the authenticated Workspace,
// and personalization belongs to the authenticated User.
export async function getOngoingSuggestionFeed(req, res) {
  try {
    const workspaceId = getWorkspaceId(req);
    const userId = getUserId(req);

    const query = ongoingQuerySchema.parse(req.query ?? {});

    const period =
      query.year === undefined
        ? null
        : {
            year: query.year,
            month: query.month,
          };

    const suggestions = await getOngoingSuggestions(workspaceId, {
      userId,
      status: query.status,
      limit: query.limit,
      period,
      activityLookbackDays: query.activityLookbackDays,
    });

    return res.status(200).json({
      success: true,
      data: {
        count: suggestions.length,
        personalized: true,
        activityLookbackDays: query.activityLookbackDays,
        ...(period ? { period } : {}),
        suggestions,
      },
    });
  } catch (error) {
    return handleSuggestionError(
      error,
      res,
      "Unable to load ongoing suggestions.",
    );
  }
}

// ======================================================
// LIST ALL SUGGESTIONS
// GET /suggestions
// ======================================================

export async function getSuggestions(req, res) {
  try {
    const workspaceId = getWorkspaceId(req);
    const query = suggestionQuerySchema.parse(req.query ?? {});

    const suggestions = await listSuggestions(workspaceId, query);

    return res.status(200).json({
      success: true,
      data: {
        count: suggestions.length,
        suggestions,
      },
    });
  } catch (error) {
    return handleSuggestionError(error, res, "Unable to load suggestions.");
  }
}

// ======================================================
// GET ONE SUGGESTION
// GET /suggestions/:suggestionId
// ======================================================

export async function getSuggestionById(req, res) {
  try {
    const workspaceId = getWorkspaceId(req);
    const { suggestionId } = suggestionIdSchema.parse(req.params);

    const suggestion = await getSuggestion(workspaceId, suggestionId);

    return res.status(200).json({
      success: true,
      data: { suggestion },
    });
  } catch (error) {
    return handleSuggestionError(error, res, "Unable to load suggestion.");
  }
}

// ======================================================
// IMPORT SUGGESTIONS
// GET /suggestions/import/:importBatchId
// ======================================================

export async function getImportSuggestionsForBatch(req, res) {
  try {
    const workspaceId = getWorkspaceId(req);
    const { importBatchId } = importBatchParamSchema.parse(req.params);

    const suggestions = await getImportSuggestions(workspaceId, importBatchId);

    return res.status(200).json({
      success: true,
      data: {
        importBatchId,
        count: suggestions.length,
        suggestions,
      },
    });
  } catch (error) {
    return handleSuggestionError(
      error,
      res,
      "Unable to load import suggestions.",
    );
  }
}

// ======================================================
// APPLY SUGGESTION
// POST /suggestions/:suggestionId/apply
// ======================================================

export async function applySuggestionAction(req, res) {
  try {
    const workspaceId = getWorkspaceId(req);
    const userId = getUserId(req);
    const { suggestionId } = suggestionIdSchema.parse(req.params);

    // Load trusted suggestion before execution for activity metadata.
    const suggestion = await getSuggestion(workspaceId, suggestionId);

    // The action service independently validates and reloads
    // the stored action before executing it.
    const result = await applySuggestion(workspaceId, suggestionId);

    // Navigation does not mean financially applied.
    if (result.requiresNavigation) {
      await recordActivitySafely(() =>
        recordNavigationActivity({
          workspaceId,
          userId,
          suggestionId,
          suggestion,
        }),
      );

      return res.status(200).json({
        success: true,
        message: "Suggestion requires navigation.",
        data: result,
      });
    }

    // Do not duplicate successful application events.
    if (result.alreadyApplied) {
      return res.status(200).json({
        success: true,
        message: "Suggestion was already applied.",
        data: result,
      });
    }

    // Record activity only after successful domain execution.
    await recordActivitySafely(() =>
      userActivityService.recordSuggestionApplied({
        workspaceId,
        userId,
        suggestionId,
        metadata: {
          actionType: suggestion.actionType,
          suggestionType: suggestion.type,
          source: suggestion.source,
        },
      }),
    );

    return res.status(200).json({
      success: true,
      message: "Suggestion applied successfully.",
      data: result,
    });
  } catch (error) {
    return handleSuggestionError(error, res, "Unable to apply suggestion.");
  }
}

// ======================================================
// DISMISS SUGGESTION
// POST /suggestions/:suggestionId/dismiss
// ======================================================

export async function dismissSuggestionAction(req, res) {
  try {
    const workspaceId = getWorkspaceId(req);
    const userId = getUserId(req);
    const { suggestionId } = suggestionIdSchema.parse(req.params);

    const result = await dismissSuggestion(workspaceId, suggestionId);

    if (!result.alreadyDismissed) {
      await recordActivitySafely(() =>
        userActivityService.recordSuggestionDismissed({
          workspaceId,
          userId,
          suggestionId,
        }),
      );
    }

    return res.status(200).json({
      success: true,
      message: result.alreadyDismissed
        ? "Suggestion was already dismissed."
        : "Suggestion dismissed.",
      data: result,
    });
  } catch (error) {
    return handleSuggestionError(error, res, "Unable to dismiss suggestion.");
  }
}
