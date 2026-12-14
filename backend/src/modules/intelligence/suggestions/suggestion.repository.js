import prisma from "../../../config/database.js";

const SURFACE = "INSIGHTS_FEED";
const NAVIGATION_ACTIONS = [
  "OPEN_BUDGET",
  "OPEN_BILLS",
  "OPEN_DEBTS",
  "OPEN_COACH",
  "ADD_EXPENSE",
];
const FINANCIAL_ACTIONS = [
  "CREATE_BILL",
  "UPDATE_BILL",
  "SET_CATEGORY_BUDGET",
  "UPDATE_GOAL_CONTRIBUTION",
  "UPDATE_DEBT_PAYMENT",
];

const normalizeLimit = (value, fallback = 50, maximum = 500) => {
  const number = Number(value);
  return Number.isInteger(number) && number > 0
    ? Math.min(number, maximum)
    : fallback;
};

const normalizePeriod = (period) => {
  const year = Number(period?.year);
  const month = Number(period?.month);
  if (
    !Number.isInteger(year) ||
    year < 1 ||
    year > 9999 ||
    !Number.isInteger(month) ||
    month < 1 ||
    month > 12
  ) {
    const error = new Error("A valid year and month are required.");
    error.statusCode = 400;
    throw error;
  }
  return { year, month };
};

const periodPrefix = (period) => {
  const { year, month } = normalizePeriod(period);
  return `ONGOING:${year}-${String(month).padStart(2, "0")}:`;
};

const currentPeriod = () => {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Africa/Johannesburg",
    year: "numeric",
    month: "numeric",
  }).formatToParts(new Date());
  return {
    year: Number(parts.find((p) => p.type === "year")?.value),
    month: Number(parts.find((p) => p.type === "month")?.value),
  };
};

const feedEligibility = (period, status) => {
  if (status !== "PENDING") return {};
  const selected = normalizePeriod(period);
  const current = currentPeriod();
  if (selected.year !== current.year || selected.month !== current.month) {
    return { actionType: { in: NAVIGATION_ACTIONS } };
  }
  return {
    OR: [
      { actionType: { in: NAVIGATION_ACTIONS } },
      { actionType: { in: FINANCIAL_ACTIONS }, expiresAt: { gt: new Date() } },
    ],
  };
};

const findById = (workspaceId, suggestionId) =>
  prisma.suggestion.findFirst({ where: { workspaceId, id: suggestionId } });

const findByDedupeKey = (workspaceId, dedupeKey) =>
  prisma.suggestion.findFirst({ where: { workspaceId, dedupeKey } });

const findPendingByDedupeKey = (workspaceId, dedupeKey) =>
  prisma.suggestion.findFirst({
    where: { workspaceId, dedupeKey, status: "PENDING" },
  });

const create = (workspaceId, data) =>
  prisma.suggestion.create({ data: { ...data, workspaceId } });

const update = async (workspaceId, suggestionId, data) => {
  const { workspaceId: _ignored, id: _id, ...updates } = data ?? {};
  const changed = await prisma.suggestion.updateMany({
    where: { workspaceId, id: suggestionId },
    data: updates,
  });
  return changed.count ? findById(workspaceId, suggestionId) : null;
};

const findAll = (
  workspaceId,
  {
    status = null,
    source = null,
    type = null,
    surface = null,
    importBatchId = null,
    importRowId = null,
    period = null,
    limit = 50,
    safeOngoingFeed = false,
  } = {},
) => {
  if (period !== null && surface !== SURFACE) {
    throw Object.assign(new Error("Period filtering requires INSIGHTS_FEED."), {
      statusCode: 400,
    });
  }
  if (safeOngoingFeed && (period === null || surface !== SURFACE)) {
    throw Object.assign(new Error("Safe feed requires a reporting period."), {
      statusCode: 400,
    });
  }
  return prisma.suggestion.findMany({
    where: {
      workspaceId,
      ...(status ? { status } : {}),
      ...(source ? { source } : {}),
      ...(type ? { type } : {}),
      ...(surface ? { surface } : {}),
      ...(importBatchId ? { importBatchId } : {}),
      ...(importRowId ? { importRowId } : {}),
      ...(period ? { dedupeKey: { startsWith: periodPrefix(period) } } : {}),
      ...(safeOngoingFeed ? feedEligibility(period, status) : {}),
    },
    orderBy: [{ priority: "desc" }, { score: "desc" }, { createdAt: "desc" }],
    take: normalizeLimit(limit),
  });
};

const findOngoingForPeriod = (
  workspaceId,
  period,
  { status = "PENDING", limit = 100 } = {},
) =>
  findAll(workspaceId, {
    status,
    surface: SURFACE,
    period,
    limit,
    safeOngoingFeed: true,
  });

const findCurrentOngoing = (workspaceId, options = {}) =>
  findOngoingForPeriod(workspaceId, currentPeriod(), options);

const expireStaleOngoingForPeriod = (workspaceId, period, activeDedupeKeys) => {
  if (!(activeDedupeKeys instanceof Set) && !Array.isArray(activeDedupeKeys)) {
    throw new TypeError("activeDedupeKeys must be an array or Set.");
  }
  const prefix = periodPrefix(period);
  const keys = [...new Set(activeDedupeKeys)];
  if (keys.some((key) => typeof key !== "string" || !key.startsWith(prefix))) {
    throw new Error("Active dedupe keys must match the reporting period.");
  }
  return prisma.suggestion.updateMany({
    where: {
      workspaceId,
      surface: SURFACE,
      status: "PENDING",
      dedupeKey: {
        startsWith: prefix,
        ...(keys.length ? { notIn: keys } : {}),
      },
    },
    data: { status: "EXPIRED", resolvedAt: new Date() },
  });
};

const findForImportBatch = (workspaceId, importBatchId, { limit = 500 } = {}) =>
  findAll(workspaceId, { importBatchId, source: "IMPORT", limit });

const findForImportRow = (workspaceId, importRowId) =>
  findAll(workspaceId, { importRowId, source: "IMPORT", limit: 20 });

// Generic trusted maintenance API; financial actions use conditional methods below.
const updateStatus = (
  workspaceId,
  suggestionId,
  status,
  {
    resolvedAt = null,
    appliedAt = null,
    snoozedUntil = null,
    appliedEntityType = undefined,
    appliedEntityId = undefined,
  } = {},
) =>
  update(workspaceId, suggestionId, {
    status,
    ...(resolvedAt !== null ? { resolvedAt } : {}),
    ...(appliedAt !== null ? { appliedAt } : {}),
    ...(snoozedUntil !== null ? { snoozedUntil } : {}),
    ...(appliedEntityType !== undefined ? { appliedEntityType } : {}),
    ...(appliedEntityId !== undefined ? { appliedEntityId } : {}),
  });

const conditionalUpdate = async (workspaceId, suggestionId, where, data) => {
  const result = await prisma.suggestion.updateMany({
    where: { id: suggestionId, workspaceId, ...where },
    data,
  });
  return result.count ? findById(workspaceId, suggestionId) : null;
};

// Only one request can claim a suggestion. ACCEPTED is an in-progress lock.
// A stranded ACCEPTED state requires reconciliation; it is NOT blindly retried.
const claimForExecution = (workspaceId, suggestionId) => {
  const now = new Date();
  return conditionalUpdate(
    workspaceId,
    suggestionId,
    {
      OR: [
        { status: "PENDING" },
        {
          status: "SNOOZED",
          OR: [{ snoozedUntil: null }, { snoozedUntil: { lte: now } }],
        },
      ],
    },
    { status: "ACCEPTED", snoozedUntil: null },
  );
};

// Refresh may replace evidence only while a suggestion is still editable.
// It must not overwrite an action payload after a concurrent claim.
const updateIfMutable = (workspaceId, suggestionId, data) => {
  const { workspaceId: _workspace, id: _id, ...updates } = data ?? {};
  return conditionalUpdate(
    workspaceId,
    suggestionId,
    {
      status: { in: ["PENDING", "SNOOZED"] },
    },
    updates,
  );
};

const markAccepted = claimForExecution;

const markApplied = async (
  workspaceId,
  suggestionId,
  { appliedEntityType = null, appliedEntityId = null } = {},
) => {
  const now = new Date();
  return conditionalUpdate(
    workspaceId,
    suggestionId,
    {
      status: "ACCEPTED",
    },
    {
      status: "APPLIED",
      resolvedAt: now,
      appliedAt: now,
      appliedEntityType,
      appliedEntityId,
    },
  );
};

const markDismissed = (workspaceId, suggestionId) =>
  conditionalUpdate(
    workspaceId,
    suggestionId,
    {
      status: { in: ["PENDING", "SNOOZED"] },
    },
    { status: "DISMISSED", resolvedAt: new Date(), snoozedUntil: null },
  );

const markExpired = (workspaceId, suggestionId) =>
  conditionalUpdate(
    workspaceId,
    suggestionId,
    {
      status: { in: ["PENDING", "SNOOZED", "ACCEPTED"] },
    },
    { status: "EXPIRED", resolvedAt: new Date(), snoozedUntil: null },
  );

const markSnoozed = (workspaceId, suggestionId, until) =>
  conditionalUpdate(
    workspaceId,
    suggestionId,
    { status: "PENDING" },
    {
      status: "SNOOZED",
      snoozedUntil: until,
    },
  );

const reactivateExpired = (workspaceId, suggestionId, data) => {
  const { workspaceId: _workspace, id: _id, ...updates } = data ?? {};
  return conditionalUpdate(
    workspaceId,
    suggestionId,
    { status: "EXPIRED" },
    {
      ...updates,
      status: "PENDING",
      resolvedAt: null,
      appliedAt: null,
      appliedEntityType: null,
      appliedEntityId: null,
      snoozedUntil: null,
    },
  );
};

const suggestionRepository = {
  findById,
  findByDedupeKey,
  findPendingByDedupeKey,
  create,
  update,
  findAll,
  findOngoingForPeriod,
  findCurrentOngoing,
  expireStaleOngoingForPeriod,
  findForImportBatch,
  findForImportRow,
  updateStatus,
  updateIfMutable,
  claimForExecution,
  markAccepted,
  markApplied,
  markDismissed,
  markExpired,
  markSnoozed,
  reactivateExpired,
};

export default suggestionRepository;
