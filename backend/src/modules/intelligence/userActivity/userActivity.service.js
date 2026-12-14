// WALLETWISE USER ACTIVITY SERVICE
// Behaviour influences relevance, never financial truth.
// Public API preserved; additive summary fields power safe personalization.

import userActivityRepository from "./userActivity.repository.js";
import suggestionRepository from "../suggestions/suggestion.repository.js";

const DEFAULT_LOOKBACK_DAYS = 30;
const MAX_LOOKBACK_DAYS = 365;
const MAX_ACTIVITY_SUMMARY_ROWS = 500;
const MAX_METADATA_BYTES = 10_000;

const ACTIVITY_TYPES = new Set([
  "SUGGESTION_VIEWED",
  "SUGGESTION_APPLIED",
  "SUGGESTION_DISMISSED",
  "SUGGESTION_SNOOZED",
  "QUICK_ACTION_USED",
  "DOMAIN_VIEWED",
  "COACH_USED",
]);

const ACTION_TYPES = new Set([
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

const SURFACES = new Set([
  "IMPORT_REVIEW",
  "INSIGHTS_FEED",
  "HOME_QUICK_ACTION",
  "COACH",
]);

const SUGGESTION_TYPES = new Set([
  "SUGGESTION_VIEWED",
  "SUGGESTION_APPLIED",
  "SUGGESTION_DISMISSED",
  "SUGGESTION_SNOOZED",
]);

const DOMAIN_VIEW_ACTIONS = new Set([
  "OPEN_BUDGET",
  "OPEN_BILLS",
  "OPEN_DEBTS",
]);

const QUICK_ACTIONS = new Set([
  "OPEN_BUDGET",
  "OPEN_BILLS",
  "OPEN_DEBTS",
  "OPEN_COACH",
  "ADD_EXPENSE",
]);

const fail = (message, statusCode = 400) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  throw error;
};

const cleanNullableString = (value) => {
  if (value === null || value === undefined) return null;
  return String(value).trim() || null;
};

const parseDate = (value, field) => {
  if (value === null || value === undefined || value === "") return null;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) fail(`${field} is invalid.`, 422);
  return date;
};

const normalizeLookbackDays = (value) => {
  const days = Number(value ?? DEFAULT_LOOKBACK_DAYS);
  if (!Number.isInteger(days) || days <= 0) {
    fail("lookbackDays must be a positive integer.", 422);
  }
  return Math.min(days, MAX_LOOKBACK_DAYS);
};

const normalizeMetadata = (metadata) => {
  if (metadata === null || metadata === undefined) return null;
  if (typeof metadata !== "object" || Array.isArray(metadata)) {
    fail("Activity metadata must be an object.", 422);
  }

  let serialized;
  try {
    serialized = JSON.stringify(metadata);
  } catch {
    fail("Activity metadata must be valid JSON.", 422);
  }

  if (Buffer.byteLength(serialized, "utf8") > MAX_METADATA_BYTES) {
    fail("Activity metadata is too large.", 422);
  }
  return metadata;
};

const validateActivityType = (value) => {
  const type = String(value ?? "")
    .trim()
    .toUpperCase();
  if (!ACTIVITY_TYPES.has(type)) {
    fail(`Unsupported activity type "${value}".`, 422);
  }
  return type;
};

const validateActionType = (value, { required = false } = {}) => {
  if (value === null || value === undefined || value === "") {
    if (required) fail("actionType is required.", 422);
    return null;
  }

  const actionType = String(value).trim().toUpperCase();
  if (!ACTION_TYPES.has(actionType)) {
    fail(`Unsupported action type "${value}".`, 422);
  }
  return actionType;
};

const validateSurface = (value) => {
  if (value === null || value === undefined || value === "") return null;

  const surface = String(value).trim().toUpperCase();
  if (!SURFACES.has(surface)) {
    fail(`Unsupported activity surface "${value}".`, 422);
  }
  return surface;
};

const requireWorkspaceMembership = async (workspaceId, userId) => {
  if (!workspaceId) fail("Workspace is required.", 400);
  if (!userId) fail("User is required.", 401);

  const member = await userActivityRepository.findWorkspaceMembership(
    workspaceId,
    userId,
  );

  if (!member) fail("User does not belong to this Workspace.", 403);
  return member;
};

const getTrustedSuggestion = async (workspaceId, suggestionId) => {
  if (!suggestionId) fail("suggestionId is required.", 422);

  const suggestion = await suggestionRepository.findById(
    workspaceId,
    suggestionId,
  );

  if (!suggestion) fail("Suggestion not found.", 404);
  return suggestion;
};

const deriveSuggestionEntity = (suggestion) => {
  if (suggestion?.appliedEntityType && suggestion?.appliedEntityId) {
    return {
      entityType: suggestion.appliedEntityType,
      entityId: suggestion.appliedEntityId,
    };
  }

  const payload = suggestion?.actionPayload;

  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return { entityType: null, entityId: null };
  }

  for (const [field, entityType] of [
    ["debtId", "DEBT"],
    ["goalId", "GOAL"],
    ["categoryId", "CATEGORY"],
    ["merchantId", "MERCHANT"],
    ["billId", "BILL"],
    ["importRowId", "IMPORT_ROW"],
  ]) {
    if (payload[field]) {
      return { entityType, entityId: String(payload[field]) };
    }
  }

  return { entityType: null, entityId: null };
};

const mapActivity = (activity) => ({
  id: activity.id,
  workspaceId: activity.workspaceId,
  userId: activity.userId,
  suggestionId: activity.suggestionId,
  type: activity.type,
  actionType: activity.actionType,
  surface: activity.surface,
  entityType: activity.entityType,
  entityId: activity.entityId,
  metadata: activity.metadata,
  occurredAt: activity.occurredAt,
  suggestion: activity.suggestion ?? null,
});

const recordSuggestionActivity = async ({
  workspaceId,
  userId,
  type,
  suggestionId,
  metadata = null,
  occurredAt = null,
}) => {
  await requireWorkspaceMembership(workspaceId, userId);

  const normalizedType = validateActivityType(type);

  if (!SUGGESTION_TYPES.has(normalizedType)) {
    fail(`${normalizedType} is not a Suggestion interaction activity.`, 422);
  }

  // Never trust action details supplied by the frontend.
  const suggestion = await getTrustedSuggestion(workspaceId, suggestionId);
  const entity = deriveSuggestionEntity(suggestion);

  const result = await userActivityRepository.create({
    workspaceId,
    userId,
    suggestionId: suggestion.id,
    type: normalizedType,
    actionType: suggestion.actionType ?? null,
    surface: suggestion.surface ?? null,
    entityType: entity.entityType,
    entityId: entity.entityId,
    metadata: normalizeMetadata(metadata),
    occurredAt: parseDate(occurredAt, "occurredAt"),
  });

  return mapActivity(result);
};

const recordDomainView = async ({
  workspaceId,
  userId,
  actionType,
  surface = null,
  entityType = null,
  entityId = null,
  metadata = null,
  occurredAt = null,
}) => {
  await requireWorkspaceMembership(workspaceId, userId);
  const action = validateActionType(actionType, { required: true });

  if (!DOMAIN_VIEW_ACTIONS.has(action)) {
    fail(`${action} is not a valid domain view action.`, 422);
  }

  return mapActivity(
    await userActivityRepository.create({
      workspaceId,
      userId,
      type: "DOMAIN_VIEWED",
      actionType: action,
      surface: validateSurface(surface),
      entityType: cleanNullableString(entityType),
      entityId: cleanNullableString(entityId),
      metadata: normalizeMetadata(metadata),
      occurredAt: parseDate(occurredAt, "occurredAt"),
    }),
  );
};

const recordQuickAction = async ({
  workspaceId,
  userId,
  actionType,
  surface = "HOME_QUICK_ACTION",
  entityType = null,
  entityId = null,
  metadata = null,
  occurredAt = null,
}) => {
  await requireWorkspaceMembership(workspaceId, userId);
  const action = validateActionType(actionType, { required: true });

  if (!QUICK_ACTIONS.has(action)) {
    fail(`${action} is not a valid Quick Action.`, 422);
  }

  return mapActivity(
    await userActivityRepository.create({
      workspaceId,
      userId,
      type: "QUICK_ACTION_USED",
      actionType: action,
      surface: validateSurface(surface),
      entityType: cleanNullableString(entityType),
      entityId: cleanNullableString(entityId),
      metadata: normalizeMetadata(metadata),
      occurredAt: parseDate(occurredAt, "occurredAt"),
    }),
  );
};

const recordCoachUse = async ({
  workspaceId,
  userId,
  surface = "COACH",
  entityType = null,
  entityId = null,
  metadata = null,
  occurredAt = null,
}) => {
  await requireWorkspaceMembership(workspaceId, userId);

  return mapActivity(
    await userActivityRepository.create({
      workspaceId,
      userId,
      type: "COACH_USED",
      actionType: "OPEN_COACH",
      surface: validateSurface(surface),
      entityType: cleanNullableString(entityType),
      entityId: cleanNullableString(entityId),
      metadata: normalizeMetadata(metadata),
      occurredAt: parseDate(occurredAt, "occurredAt"),
    }),
  );
};

const recordActivity = async ({
  workspaceId,
  userId,
  type,
  suggestionId = null,
  actionType = null,
  surface = null,
  entityType = null,
  entityId = null,
  metadata = null,
  occurredAt = null,
}) => {
  const normalizedType = validateActivityType(type);
  const common = { workspaceId, userId, metadata, occurredAt };

  if (SUGGESTION_TYPES.has(normalizedType)) {
    return recordSuggestionActivity({
      ...common,
      type: normalizedType,
      suggestionId,
    });
  }

  if (normalizedType === "DOMAIN_VIEWED") {
    return recordDomainView({
      ...common,
      actionType,
      surface,
      entityType,
      entityId,
    });
  }

  if (normalizedType === "QUICK_ACTION_USED") {
    return recordQuickAction({
      ...common,
      actionType,
      surface: surface ?? "HOME_QUICK_ACTION",
      entityType,
      entityId,
    });
  }

  if (normalizedType === "COACH_USED") {
    return recordCoachUse({
      ...common,
      surface: surface ?? "COACH",
      entityType,
      entityId,
    });
  }

  fail(
    `Activity type "${normalizedType}" cannot be recorded through this endpoint.`,
    422,
  );
};

const recordSuggestionViewed = (args) =>
  recordSuggestionActivity({ ...args, type: "SUGGESTION_VIEWED" });

const recordSuggestionApplied = (args) =>
  recordSuggestionActivity({ ...args, type: "SUGGESTION_APPLIED" });

const recordSuggestionDismissed = (args) =>
  recordSuggestionActivity({ ...args, type: "SUGGESTION_DISMISSED" });

const recordSuggestionSnoozed = (args) =>
  recordSuggestionActivity({ ...args, type: "SUGGESTION_SNOOZED" });

const getRecentActivity = async (
  workspaceId,
  userId,
  {
    type = null,
    actionType = null,
    surface = null,
    suggestionId = null,
    entityType = null,
    entityId = null,
    since = null,
    until = null,
    limit = 100,
  } = {},
) => {
  await requireWorkspaceMembership(workspaceId, userId);

  const activities = await userActivityRepository.findRecent(
    workspaceId,
    userId,
    {
      type: type ? validateActivityType(type) : null,
      actionType: actionType ? validateActionType(actionType) : null,
      surface: surface ? validateSurface(surface) : null,
      suggestionId,
      entityType,
      entityId,
      since: parseDate(since, "since"),
      until: parseDate(until, "until"),
      limit,
    },
  );

  return activities.map(mapActivity);
};

const getDomainForAction = (actionType) => {
  switch (actionType) {
    case "OPEN_BUDGET":
    case "SET_CATEGORY_BUDGET":
      return "BUDGET";

    case "OPEN_BILLS":
    case "CREATE_BILL":
    case "UPDATE_BILL":
      return "BILLS";

    case "OPEN_DEBTS":
    case "UPDATE_DEBT_PAYMENT":
      return "DEBT";

    case "UPDATE_GOAL_CONTRIBUTION":
      return "GOALS";

    case "OPEN_COACH":
      return "COACH";

    case "ADD_EXPENSE":
      return "TRANSACTIONS";

    case "RESOLVE_IMPORT_ROW":
      return "IMPORT";

    default:
      return null;
  }
};

const getActivityWeight = (activity) => {
  switch (activity.type) {
    case "SUGGESTION_APPLIED":
      return 4;

    case "QUICK_ACTION_USED":
      return 2.5;

    case "DOMAIN_VIEWED":
    case "COACH_USED":
      return 1.5;

    case "SUGGESTION_VIEWED":
      return 0.5;

    default:
      return 0;
  }
};

const increment = (map, key, amount = 1) => {
  if (key) map[key] = Number(map[key] ?? 0) + amount;
};

const topEntries = (map, limit = 5) =>
  Object.entries(map)
    .map(([key, value]) => ({
      key,
      value: Number(value.toFixed(2)),
    }))
    .sort((a, b) => b.value - a.value)
    .slice(0, limit);

const getActivitySummary = async (
  workspaceId,
  userId,
  { lookbackDays = DEFAULT_LOOKBACK_DAYS } = {},
) => {
  await requireWorkspaceMembership(workspaceId, userId);

  const days = normalizeLookbackDays(lookbackDays);
  const until = new Date();
  const since = new Date(until.getTime() - days * 86_400_000);

  const activities = await userActivityRepository.findRecent(
    workspaceId,
    userId,
    {
      since,
      until,
      limit: MAX_ACTIVITY_SUMMARY_ROWS,
    },
  );

  const byType = {};
  const byAction = {};
  const byPositiveAction = {};
  const bySurface = {};
  const byDomain = {};
  const entityRelevance = {};
  const repetitionBySuggestionId = {};
  const viewedSuggestionDays = new Set();

  let viewed = 0;
  let applied = 0;
  let dismissed = 0;
  let snoozed = 0;
  let quickActions = 0;
  let domainViews = 0;
  let coachUses = 0;

  for (const activity of activities) {
    increment(byType, activity.type);

    // Preserve the raw count for reporting.
    increment(byAction, activity.actionType);
    increment(bySurface, activity.surface);

    // Repeated renders of the same suggestion on one day
    // should not be independent engagement signals.
    const suggestionId = activity.suggestionId
      ? String(activity.suggestionId)
      : null;

    const viewedDayKey =
      activity.type === "SUGGESTION_VIEWED" && suggestionId
        ? `${suggestionId}:${new Date(activity.occurredAt)
            .toISOString()
            .slice(0, 10)}`
        : null;

    const duplicateView =
      viewedDayKey !== null && viewedSuggestionDays.has(viewedDayKey);

    if (viewedDayKey) {
      viewedSuggestionDays.add(viewedDayKey);
    }

    const weight = duplicateView ? 0 : getActivityWeight(activity);

    if (weight > 0) {
      increment(byDomain, getDomainForAction(activity.actionType), weight);

      if (activity.entityType && activity.entityId) {
        increment(
          entityRelevance,
          `${activity.entityType}:${activity.entityId}`,
          weight,
        );
      }

      // Dismissals and snoozes never increase preferences.
      increment(byPositiveAction, activity.actionType);
    }

    if (suggestionId) {
      const repetition = repetitionBySuggestionId[suggestionId] ?? {
        dismissalCount: 0,
        recentlyShownCount: 0,
      };

      if (activity.type === "SUGGESTION_DISMISSED") {
        repetition.dismissalCount += 1;
      }

      if (activity.type === "SUGGESTION_VIEWED" && !duplicateView) {
        repetition.recentlyShownCount += 1;
      }

      repetitionBySuggestionId[suggestionId] = repetition;
    }

    switch (activity.type) {
      case "SUGGESTION_VIEWED":
        viewed++;
        break;
      case "SUGGESTION_APPLIED":
        applied++;
        break;
      case "SUGGESTION_DISMISSED":
        dismissed++;
        break;
      case "SUGGESTION_SNOOZED":
        snoozed++;
        break;
      case "QUICK_ACTION_USED":
        quickActions++;
        break;
      case "DOMAIN_VIEWED":
        domainViews++;
        break;
      case "COACH_USED":
        coachUses++;
        break;
      default:
        break;
    }
  }

  const resolved = applied + dismissed + snoozed;

  return {
    period: {
      lookbackDays: days,
      since,
      until,
    },

    totalActivities: activities.length,

    suggestionInteractions: {
      viewed,
      applied,
      dismissed,
      snoozed,
      acceptanceRate:
        resolved > 0 ? Number((applied / resolved).toFixed(4)) : 0,
      dismissalRate:
        resolved > 0 ? Number((dismissed / resolved).toFixed(4)) : 0,
    },

    usage: {
      quickActions,
      domainViews,
      coachUses,
    },

    counts: {
      byType,
      byAction,
      bySurface,
      byPositiveAction,
    },

    personalization: {
      domainRelevance: byDomain,
      entityRelevance,
      repetitionBySuggestionId,
      topDomains: topEntries(byDomain),
      topActions: topEntries(byPositiveAction),
      topEntities: topEntries(entityRelevance),
    },
  };
};

const getSuggestionActivityHistory = async (
  workspaceId,
  userId,
  suggestionId,
  { limit = 50 } = {},
) => {
  await requireWorkspaceMembership(workspaceId, userId);
  await getTrustedSuggestion(workspaceId, suggestionId);

  const items = await userActivityRepository.findForSuggestion(
    workspaceId,
    userId,
    suggestionId,
    { limit },
  );

  return items.map(mapActivity);
};

const userActivityService = {
  recordActivity,
  recordSuggestionActivity,
  recordSuggestionViewed,
  recordSuggestionApplied,
  recordSuggestionDismissed,
  recordSuggestionSnoozed,
  recordDomainView,
  recordQuickAction,
  recordCoachUse,
  getRecentActivity,
  getActivitySummary,
  getSuggestionActivityHistory,
};

export {
  recordActivity,
  recordSuggestionActivity,
  recordSuggestionViewed,
  recordSuggestionApplied,
  recordSuggestionDismissed,
  recordSuggestionSnoozed,
  recordDomainView,
  recordQuickAction,
  recordCoachUse,
  getRecentActivity,
  getActivitySummary,
  getSuggestionActivityHistory,
};

export default userActivityService;
