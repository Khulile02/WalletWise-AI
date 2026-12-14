// WALLETWISE USER ACTIVITY REPOSITORY
//
// Responsibilities:
//
// 1. Persist behavioural events.
// 2. Read recent user behaviour.
// 3. Read Suggestion interaction history.
// 4. Support activity summarisation / personalization.
// 5. Keep all queries scoped to BOTH:
//
//    workspaceId
//    userId
//
// IMPORTANT:
//
// User Activity is behavioural evidence.
//
// It is NOT financial truth.
//
// This repository does NOT:
//
// - create Suggestions
// - rank Suggestions
// - modify Bills
// - modify Budgets
// - modify Goals
// - modify Debts
//
// Those responsibilities belong to their own domains.

import prisma from "../../../config/database.js";

// SELECT
//
// Keep the activity response intentional.
//
// We expose enough Suggestion information for later
// correlation/ranking without loading the entire
// Suggestion action payload/evidence every time.

const activitySelect = {
  id: true,

  workspaceId: true,

  userId: true,

  suggestionId: true,

  type: true,

  actionType: true,

  surface: true,

  entityType: true,

  entityId: true,

  metadata: true,

  occurredAt: true,

  suggestion: {
    select: {
      id: true,

      source: true,

      type: true,

      surface: true,

      status: true,

      actionType: true,

      title: true,

      appliedEntityType: true,

      appliedEntityId: true,
    },
  },
};

// LIMIT

const normalizeLimit = (value, fallback = 100, maximum = 500) => {
  const number = Number(value);

  if (!Number.isInteger(number) || number <= 0) {
    return fallback;
  }

  return Math.min(number, maximum);
};

// DATE

const normalizeDate = (value) => {
  if (value === null || value === undefined || value === "") {
    return null;
  }

  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }

  const date = new Date(value);

  return Number.isNaN(date.getTime()) ? null : date;
};

// CREATE ACTIVITY

const create = async ({
  workspaceId,
  userId,

  suggestionId = null,

  type,

  actionType = null,

  surface = null,

  entityType = null,

  entityId = null,

  metadata = null,

  occurredAt = null,
}) => {
  return prisma.userActivity.create({
    data: {
      workspaceId,

      userId,

      suggestionId,

      type,

      actionType,

      surface,

      entityType,

      entityId,

      metadata,

      ...(occurredAt
        ? {
            occurredAt: normalizeDate(occurredAt),
          }
        : {}),
    },

    select: activitySelect,
  });
};

// FIND ONE
//
// Scoped to both Workspace and User.
//
// This prevents:
//
// User A
//
// from retrieving:
//
// User B's activity
//
// even if they somehow know the activity UUID.

const findById = async (workspaceId, userId, activityId) => {
  return prisma.userActivity.findFirst({
    where: {
      id: activityId,

      workspaceId,

      userId,
    },

    select: activitySelect,
  });
};

// FIND RECENT
//
// Main activity feed query.
//
// Supports:
//
// - personalization window
// - suggestion repetition detection
// - quick action preference
// - Coach usage frequency
// - domain interest
//
// Examples:
//
// last 30 days
//
// type = DOMAIN_VIEWED
//
// actionType = OPEN_DEBTS

const findRecent = async (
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
  const where = {
    workspaceId,

    userId,
  };

  // ====================================================
  // FILTERS
  // ====================================================

  if (type) {
    where.type = type;
  }

  if (actionType) {
    where.actionType = actionType;
  }

  if (surface) {
    where.surface = surface;
  }

  if (suggestionId) {
    where.suggestionId = suggestionId;
  }

  if (entityType) {
    where.entityType = entityType;
  }

  if (entityId) {
    where.entityId = entityId;
  }

  // ====================================================
  // DATE RANGE
  // ====================================================

  const start = normalizeDate(since);

  const end = normalizeDate(until);

  if (start || end) {
    where.occurredAt = {};

    if (start) {
      where.occurredAt.gte = start;
    }

    if (end) {
      where.occurredAt.lte = end;
    }
  }

  // ====================================================
  // QUERY
  // ====================================================

  return prisma.userActivity.findMany({
    where,

    orderBy: [
      {
        occurredAt: "desc",
      },

      {
        id: "desc",
      },
    ],

    take: normalizeLimit(limit),

    select: activitySelect,
  });
};

// FIND FOR SUGGESTION
//
// Example:
//
// Suggestion:
//
// "Increase Dining budget to R2,700?"
//
// History:
//
// VIEWED
// VIEWED
// DISMISSED
//
// This later helps WalletWise avoid repeatedly promoting
// a recommendation the user clearly does not want.

const findForSuggestion = async (
  workspaceId,
  userId,
  suggestionId,
  { limit = 50 } = {},
) => {
  return prisma.userActivity.findMany({
    where: {
      workspaceId,

      userId,

      suggestionId,
    },

    orderBy: [
      {
        occurredAt: "desc",
      },

      {
        id: "desc",
      },
    ],

    take: normalizeLimit(limit, 50, 200),

    select: activitySelect,
  });
};

// FIND LATEST MATCHING
//
// Useful for:
// - duplicate suppression
// - "has user done this recently?"
// - repeated Coach/navigation behavior
//
// Example:
//
// Find latest:
//
// DOMAIN_VIEWED
// +
// OPEN_DEBTS

const findLatestMatching = async (
  workspaceId,
  userId,
  {
    type = null,

    actionType = null,

    suggestionId = null,

    entityType = null,

    entityId = null,

    surface = null,
  } = {},
) => {
  const where = {
    workspaceId,

    userId,
  };

  if (type) {
    where.type = type;
  }

  if (actionType) {
    where.actionType = actionType;
  }

  if (suggestionId) {
    where.suggestionId = suggestionId;
  }

  if (entityType) {
    where.entityType = entityType;
  }

  if (entityId) {
    where.entityId = entityId;
  }

  if (surface) {
    where.surface = surface;
  }

  return prisma.userActivity.findFirst({
    where,

    orderBy: [
      {
        occurredAt: "desc",
      },

      {
        id: "desc",
      },
    ],

    select: activitySelect,
  });
};

// COUNT
//
// General count used by activity summaries.
//
// Examples:
//
// How many times has the user:
//
// - opened Budget?
// - opened Debts?
// - dismissed Suggestions?
// - used Coach?

const count = async (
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
  } = {},
) => {
  const where = {
    workspaceId,

    userId,
  };

  if (type) {
    where.type = type;
  }

  if (actionType) {
    where.actionType = actionType;
  }

  if (surface) {
    where.surface = surface;
  }

  if (suggestionId) {
    where.suggestionId = suggestionId;
  }

  if (entityType) {
    where.entityType = entityType;
  }

  if (entityId) {
    where.entityId = entityId;
  }

  const start = normalizeDate(since);

  const end = normalizeDate(until);

  if (start || end) {
    where.occurredAt = {};

    if (start) {
      where.occurredAt.gte = start;
    }

    if (end) {
      where.occurredAt.lte = end;
    }
  }

  return prisma.userActivity.count({
    where,
  });
};

// COUNT BY TYPE
//
// Produces:
//
// [
//   {
//     type: "DOMAIN_VIEWED",
//     _count: { _all: 8 }
//   },
//   ...
// ]
//
// Service layer converts this into a friendlier summary.

const countByType = async (
  workspaceId,
  userId,
  {
    since = null,

    until = null,
  } = {},
) => {
  const where = {
    workspaceId,

    userId,
  };

  const start = normalizeDate(since);

  const end = normalizeDate(until);

  if (start || end) {
    where.occurredAt = {};

    if (start) {
      where.occurredAt.gte = start;
    }

    if (end) {
      where.occurredAt.lte = end;
    }
  }

  return prisma.userActivity.groupBy({
    by: ["type"],

    where,

    _count: {
      _all: true,
    },
  });
};

// COUNT BY ACTION
//
// Example result:
//
// OPEN_DEBTS  = 8
// OPEN_BUDGET = 3
// OPEN_BILLS  = 2
//
// This is one of the main inputs into User Activity
// personalization.
//
// IMPORTANT:
//
// These values can add relevance.
//
// They do NOT replace financial priority.

const countByActionType = async (
  workspaceId,
  userId,
  {
    since = null,

    until = null,
  } = {},
) => {
  const where = {
    workspaceId,

    userId,

    actionType: {
      not: null,
    },
  };

  const start = normalizeDate(since);

  const end = normalizeDate(until);

  if (start || end) {
    where.occurredAt = {};

    if (start) {
      where.occurredAt.gte = start;
    }

    if (end) {
      where.occurredAt.lte = end;
    }
  }

  return prisma.userActivity.groupBy({
    by: ["actionType"],

    where,

    _count: {
      _all: true,
    },

    orderBy: {
      _count: {
        actionType: "desc",
      },
    },
  });
};

// COUNT BY ENTITY
//
// Example:
//
// DEBT:<id>        = 5
// CATEGORY:<id>    = 3
//
// Later this can improve entity-level relevance.
//
// Example:
//
// User repeatedly reviews one particular Debt.
//
// That Debt's suggestion receives a small relevance
// bonus.

const countByEntity = async (
  workspaceId,
  userId,
  {
    since = null,

    until = null,
  } = {},
) => {
  const where = {
    workspaceId,

    userId,

    entityType: {
      not: null,
    },

    entityId: {
      not: null,
    },
  };

  const start = normalizeDate(since);

  const end = normalizeDate(until);

  if (start || end) {
    where.occurredAt = {};

    if (start) {
      where.occurredAt.gte = start;
    }

    if (end) {
      where.occurredAt.lte = end;
    }
  }

  return prisma.userActivity.groupBy({
    by: ["entityType", "entityId"],

    where,

    _count: {
      _all: true,
    },
  });
};

// WORKSPACE MEMBERSHIP
//
// User Activity is user-specific.
//
// Before accepting a client-originated activity event,
// the Service layer can verify that:
//
// userId
//
// is actually a member of:
//
// workspaceId

const findWorkspaceMembership = async (workspaceId, userId) => {
  return prisma.workspaceMember.findUnique({
    where: {
      workspaceId_userId: {
        workspaceId,

        userId,
      },
    },

    select: {
      id: true,

      workspaceId: true,

      userId: true,

      role: true,
    },
  });
};

// DELETE OLD ACTIVITY
//
// Not used immediately.
//
// Added now so we have a clean retention boundary later.
//
// Example:
//
// Keep detailed User Activity for 12 months,
// while keeping aggregated personalization summaries
// separately if necessary.
//
// IMPORTANT:
//
// Do NOT call this automatically yet.

const deleteOlderThan = async (before) => {
  const date = normalizeDate(before);

  if (!date) {
    throw new Error("A valid activity retention date is required.");
  }

  return prisma.userActivity.deleteMany({
    where: {
      occurredAt: {
        lt: date,
      },
    },
  });
};

// EXPORT

const userActivityRepository = {
  create,

  findById,

  findRecent,

  findForSuggestion,

  findLatestMatching,

  count,

  countByType,

  countByActionType,

  countByEntity,

  findWorkspaceMembership,

  deleteOlderThan,
};

export {
  create,
  findById,
  findRecent,
  findForSuggestion,
  findLatestMatching,
  count,
  countByType,
  countByActionType,
  countByEntity,
  findWorkspaceMembership,
  deleteOlderThan,
};

export default userActivityRepository;
