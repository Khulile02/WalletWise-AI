import {
  createPythonSuggestionsClient,
  SuggestionServiceError,
} from "./pythonSuggestionsClient.js";

import suggestionRepository from "./suggestion.repository.js";
import merchantService from "../../finance/merchants/merchant.service.js";
import categoryService from "../../finance/categories/category.service.js";
import suggestionContextService from "./suggestion.context.service.js";
import suggestionPriorityService from "./suggestion.priority.service.js";
import userActivityService from "../userActivity/userActivity.service.js";
import { importSuggestionCandidateSchema } from "./suggestion.validation.js";

const IMPORT_AI_SUGGESTION_THRESHOLD = 0.8;
const ONGOING_SURFACE = "INSIGHTS_FEED";
const DEFAULT_ONGOING_LIMIT = 8;
const DEFAULT_ACTIVITY_LOOKBACK_DAYS = 30;
const ONGOING_PERSISTENCE_POOL_LIMIT = 25;
const HEALTHY_BUFFER_PERCENTAGE = 10;
const SAFE_BUDGET_FORECAST_CONFIDENCE = new Set(["MEDIUM", "HIGH"]);

let pythonSuggestionsClient = null;

function getPythonClient() {
  if (!pythonSuggestionsClient) {
    pythonSuggestionsClient = createPythonSuggestionsClient();
  }
  return pythonSuggestionsClient;
}

const toNumber = (value) => {
  const number = Number(value ?? 0);
  return Number.isFinite(number) ? number : 0;
};

const formatMoney = (value) => toNumber(value).toFixed(2);

const normalizeText = (value) =>
  String(value ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const clamp = (value, min, max) => {
  const number = Number(value);
  if (!Number.isFinite(number)) return min;
  return Math.min(Math.max(number, min), max);
};

const unique = (values) => [...new Set((values ?? []).filter(Boolean))];

const mapSuggestion = (suggestion) => ({
  id: suggestion.id,
  workspaceId: suggestion.workspaceId,
  source: suggestion.source,
  type: suggestion.type,
  surface: suggestion.surface,
  status: suggestion.status,
  priority: suggestion.priority,
  score: suggestion.score,
  confidence: suggestion.confidence,
  title: suggestion.title,
  message: suggestion.message,
  actionType: suggestion.actionType,
  actionLabel: suggestion.actionLabel,
  actionPayload: suggestion.actionPayload,
  evidence: suggestion.evidence,
  importBatchId: suggestion.importBatchId,
  importRowId: suggestion.importRowId,
  appliedEntityType: suggestion.appliedEntityType,
  appliedEntityId: suggestion.appliedEntityId,
  snoozedUntil: suggestion.snoozedUntil,
  expiresAt: suggestion.expiresAt,
  resolvedAt: suggestion.resolvedAt,
  appliedAt: suggestion.appliedAt,
  createdAt: suggestion.createdAt,
  updatedAt: suggestion.updatedAt,
});

// ======================================================
// IMPORT CANDIDATES
// ======================================================

const STRUCTURAL_FLAGS = new Set([
  "POSSIBLE_DUPLICATE",
  "POSSIBLE_TRANSFER",
  "POSSIBLE_TRANSFER_PAIR",
  "POSSIBLE_CARD_PAYMENT",
  "POSSIBLE_REFUND",
  "POSSIBLE_REVERSAL",
]);

const getReviewData = (row) =>
  row?.reviewData && typeof row.reviewData === "object" ? row.reviewData : {};

const hasStructuralFlag = (row) => {
  const review = getReviewData(row);
  const flags = Array.isArray(review.flags) ? review.flags : [];
  return flags.some((flag) => STRUCTURAL_FLAGS.has(flag));
};

const getReviewConfidence = ({
  review,
  detectedMerchant,
  suggestedCategory,
}) => {
  const values = [
    review?.confidence,
    review?.aiSuggestion?.confidence,
    detectedMerchant?.confidence,
    suggestedCategory?.confidence,
  ]
    .map(Number)
    .filter(Number.isFinite);

  return values.length > 0 ? Math.max(...values) : 0;
};

const getCategoryTypeForDirection = (direction) => {
  if (direction === "INFLOW") return "INCOME";
  if (direction === "OUTFLOW") return "EXPENSE";
  return "BOTH";
};

const buildMerchantResolution = async ({
  workspaceId,
  detectedMerchant,
  categoryId,
}) => {
  if (!detectedMerchant?.name) return { action: "NONE" };

  if (detectedMerchant.merchantId) {
    return {
      action: "ASSIGN",
      merchantId: detectedMerchant.merchantId,
    };
  }

  const existing = await merchantService.findMerchantByName(
    workspaceId,
    detectedMerchant.name,
  );

  if (existing) {
    if (existing.isActive === false) return { action: "NONE" };

    return {
      action: "ASSIGN",
      merchantId: existing.id,
    };
  }

  return {
    action: "CREATE",
    name: detectedMerchant.name,
    defaultCategoryId: categoryId ?? null,
  };
};

const getCategoryProposal = ({ row, suggestedCategory, aiSuggestion }) => {
  if (
    suggestedCategory?.name &&
    !suggestedCategory.categoryId &&
    suggestedCategory.existsInWorkspace === false &&
    Number(suggestedCategory.confidence ?? 0) >= IMPORT_AI_SUGGESTION_THRESHOLD
  ) {
    return {
      name: suggestedCategory.name,
      categoryType: getCategoryTypeForDirection(row.direction),
      source: "RULE",
      confidence: Number(suggestedCategory.confidence),
    };
  }

  const confidence = Number(aiSuggestion?.confidence ?? 0);
  if (confidence < IMPORT_AI_SUGGESTION_THRESHOLD) return null;

  const name = String(
    aiSuggestion?.categoryProposal?.name ??
      aiSuggestion?.proposedCategoryName ??
      "",
  ).trim();

  if (!name) return null;

  return {
    name,
    categoryType: getCategoryTypeForDirection(row.direction),
    source: "AI",
    confidence,
  };
};

const buildCategoryResolution = async ({
  workspaceId,
  row,
  suggestedCategory,
  aiSuggestion,
}) => {
  if (suggestedCategory?.categoryId) {
    const category = await categoryService.getCategory(
      workspaceId,
      suggestedCategory.categoryId,
    );

    if (category.isActive === false) return { action: "NONE" };

    return {
      action: "ASSIGN",
      categoryId: category.id,
    };
  }

  const proposal = getCategoryProposal({
    row,
    suggestedCategory,
    aiSuggestion,
  });

  if (!proposal) return { action: "NONE" };

  const existing = await categoryService.findCategoryByName(
    workspaceId,
    proposal.name,
  );

  if (existing) {
    if (existing.isActive === false) return { action: "NONE" };

    return {
      action: "ASSIGN",
      categoryId: existing.id,
    };
  }

  return {
    action: "CREATE",
    name: proposal.name,
    description: null,
    categoryType: proposal.categoryType,
  };
};

const getCategoryDisplayName = ({
  suggestedCategory,
  aiSuggestion,
  categoryAction,
}) => {
  if (categoryAction.action === "ASSIGN") {
    return suggestedCategory?.name ?? aiSuggestion?.categoryName ?? null;
  }

  if (categoryAction.action === "CREATE") {
    return categoryAction.name ?? null;
  }

  return null;
};

const buildImportSuggestionTitle = ({
  detectedMerchant,
  categoryDisplayName,
  merchantAction,
  categoryAction,
}) => {
  const createMerchant = merchantAction.action === "CREATE";
  const createCategory = categoryAction.action === "CREATE";

  if (createMerchant && createCategory) {
    return `Add ${detectedMerchant.name} and create ${categoryDisplayName}?`;
  }
  if (createCategory) return `Create ${categoryDisplayName}?`;
  if (createMerchant && detectedMerchant?.name) {
    return `Add ${detectedMerchant.name}?`;
  }
  if (categoryDisplayName) {
    return `Classify this as ${categoryDisplayName}?`;
  }
  if (detectedMerchant?.name) {
    return `Apply ${detectedMerchant.name}?`;
  }

  return "Resolve this transaction?";
};

const buildImportSuggestionMessage = ({
  row,
  detectedMerchant,
  categoryDisplayName,
  merchantAction,
  categoryAction,
}) => {
  const parts = [];

  if (detectedMerchant?.name && merchantAction.action === "CREATE") {
    parts.push(
      `WalletWise thinks this transaction is from ${detectedMerchant.name}, which is not currently in your merchant list.`,
    );
  } else if (detectedMerchant?.name) {
    parts.push(
      `WalletWise identified this transaction as ${detectedMerchant.name}.`,
    );
  }

  if (categoryDisplayName && categoryAction.action === "CREATE") {
    parts.push(
      `WalletWise recommends creating a new category called ${categoryDisplayName} for this transaction.`,
    );
  } else if (categoryDisplayName && categoryAction.action === "ASSIGN") {
    parts.push(`The suggested category is ${categoryDisplayName}.`);
  }

  if (parts.length === 0) {
    parts.push(
      `WalletWise found a possible resolution for "${row.description}".`,
    );
  }

  return parts.join(" ");
};

const buildImportActionLabel = ({ merchantAction, categoryAction }) => {
  const createMerchant = merchantAction.action === "CREATE";
  const createCategory = categoryAction.action === "CREATE";

  if (createCategory) return "Create & Apply";
  if (createMerchant && categoryAction.action === "ASSIGN") {
    return "Add & Apply";
  }
  if (createMerchant) return "Add Merchant";

  return "Apply";
};

const isImportResolutionActionable = ({
  row,
  merchantAction,
  categoryAction,
}) => {
  if (merchantAction.action === "NONE" && categoryAction.action === "NONE") {
    return false;
  }

  if (row.direction === "OUTFLOW" && categoryAction.action === "NONE") {
    return false;
  }

  return true;
};

const buildImportSuggestionCandidate = async ({
  workspaceId,
  importBatch,
  row,
}) => {
  if (row.reviewRequired !== true) return null;
  if (row.decision && row.decision !== "PENDING") return null;
  if (hasStructuralFlag(row)) return null;

  const review = getReviewData(row);
  const detectedMerchant = review.detectedMerchant ?? null;
  const suggestedCategory = review.suggestedCategory ?? null;
  const aiSuggestion = review.aiSuggestion ?? null;

  const categoryAction = await buildCategoryResolution({
    workspaceId,
    row,
    suggestedCategory,
    aiSuggestion,
  });

  const merchantAction = await buildMerchantResolution({
    workspaceId,
    detectedMerchant,
    categoryId:
      categoryAction.action === "ASSIGN" ? categoryAction.categoryId : null,
  });

  if (
    !isImportResolutionActionable({
      row,
      merchantAction,
      categoryAction,
    })
  ) {
    return null;
  }

  const categoryDisplayName = getCategoryDisplayName({
    suggestedCategory,
    aiSuggestion,
    categoryAction,
  });

  const confidence = getReviewConfidence({
    review,
    detectedMerchant,
    suggestedCategory,
  });

  return importSuggestionCandidateSchema.parse({
    importBatchId: importBatch.id,
    importRowId: row.id,
    priority: 1000,
    score: Number((confidence * 100).toFixed(2)),
    confidence,
    title: buildImportSuggestionTitle({
      detectedMerchant,
      categoryDisplayName,
      merchantAction,
      categoryAction,
    }),
    message: buildImportSuggestionMessage({
      row,
      detectedMerchant,
      categoryDisplayName,
      merchantAction,
      categoryAction,
    }),
    actionLabel: buildImportActionLabel({
      merchantAction,
      categoryAction,
    }),
    actionPayload: {
      importBatchId: importBatch.id,
      importRowId: row.id,
      merchant: merchantAction,
      category: categoryAction,
    },
    evidence: {
      rowNumber: row.rowNumber,
      description: row.description,
      amount: row.amount?.toString?.() ?? String(row.amount),
      direction: row.direction,
      detectedMerchant,
      suggestedCategory,
      aiSuggestion,
      categoryProposal: aiSuggestion?.categoryProposal ?? null,
      categoryAction,
      merchantAction,
      flags: Array.isArray(review.flags) ? review.flags : [],
      reviewConfidence: confidence,
      analysisVersion: importBatch.analysisVersion ?? null,
    },
  });
};

const persistImportSuggestion = async ({ workspaceId, candidate }) => {
  const dedupeKey = `IMPORT:${candidate.importRowId}:RESOLUTION`;

  const existing = await suggestionRepository.findByDedupeKey(
    workspaceId,
    dedupeKey,
  );

  if (
    existing &&
    ["ACCEPTED", "APPLIED", "DISMISSED", "EXPIRED"].includes(existing.status)
  ) {
    return mapSuggestion(existing);
  }

  const data = {
    importBatchId: candidate.importBatchId,
    importRowId: candidate.importRowId,
    source: "IMPORT",
    type: "IMPORT_RESOLUTION",
    surface: "IMPORT_REVIEW",
    priority: candidate.priority,
    score: candidate.score,
    confidence: candidate.confidence ?? null,
    title: candidate.title,
    message: candidate.message,
    actionType: "RESOLVE_IMPORT_ROW",
    actionLabel: candidate.actionLabel,
    actionPayload: candidate.actionPayload,
    evidence: candidate.evidence ?? null,
  };

  if (existing) {
    const updated = await suggestionRepository.updateIfMutable(
      workspaceId,
      existing.id,
      data,
    );
    return mapSuggestion(
      updated ??
        (await suggestionRepository.findById(workspaceId, existing.id)),
    );
  }

  const created = await suggestionRepository.create(workspaceId, {
    ...data,
    status: "PENDING",
    dedupeKey,
  });

  return mapSuggestion(created);
};

const createImportSuggestions = async ({ workspaceId, importBatch }) => {
  if (!importBatch?.id) {
    const error = new Error("Import batch is required.");
    error.statusCode = 400;
    throw error;
  }

  const rows = Array.isArray(importBatch.rows) ? importBatch.rows : [];
  const suggestions = [];

  for (const row of rows) {
    const candidate = await buildImportSuggestionCandidate({
      workspaceId,
      importBatch,
      row,
    });

    if (!candidate) continue;

    const suggestion = await persistImportSuggestion({
      workspaceId,
      candidate,
    });

    suggestions.push(suggestion);
  }

  return {
    importBatchId: importBatch.id,
    count: suggestions.length,
    suggestions,
  };
};

// ======================================================
// INSIGHT CANDIDATES
// ======================================================

const INSIGHT_CONFIG = {
  PLAN_SHORTFALL: {
    domain: "FINANCIAL_RISK",
    actionType: "OPEN_BUDGET",
    actionLabel: "Review Plan",
    groupKey: "FINANCIAL_PLAN:PRESSURE",
  },
  PLAN_TIGHT: {
    domain: "FINANCIAL_RISK",
    actionType: "OPEN_BUDGET",
    actionLabel: "Review Plan",
    groupKey: "FINANCIAL_PLAN:PRESSURE",
  },
  NO_EXPECTED_INCOME: {
    domain: "BUDGET",
    actionType: "OPEN_BUDGET",
    actionLabel: "Update Budget",
    groupKey: "BUDGET:INCOME",
  },
  OVERALL_BUDGET_EXCEEDED: {
    domain: "BUDGET",
    actionType: "OPEN_BUDGET",
    actionLabel: "Review Overall Budget",
    groupKey: "BUDGET:OVERALL",
  },
  OVERALL_BUDGET_NEAR_LIMIT: {
    domain: "BUDGET",
    actionType: "OPEN_BUDGET",
    actionLabel: "Review Overall Budget",
    groupKey: "BUDGET:OVERALL",
  },
  CATEGORY_OVER_BUDGET: {
    domain: "BUDGET",
    actionType: "OPEN_BUDGET",
    actionLabel: "Review Budget",
  },
  CATEGORY_NEAR_LIMIT: {
    domain: "BUDGET",
    actionType: "OPEN_BUDGET",
    actionLabel: "Review Budget",
  },
  CATEGORY_BUDGET_EXCEEDED: {
    domain: "BUDGET",
    actionType: "OPEN_BUDGET",
    actionLabel: "Review Budget",
    groupKey: "BUDGET:TOTAL",
  },
  UNBUDGETED_SPENDING: {
    domain: "BUDGET",
    actionType: "OPEN_BUDGET",
    actionLabel: "Review Budget",
    groupKey: "BUDGET:UNBUDGETED",
  },
  UNBUDGETED_SPENDING_RATE: {
    domain: "BUDGET",
    actionType: "OPEN_BUDGET",
    actionLabel: "Review Budget",
    groupKey: "BUDGET:UNBUDGETED",
  },
  LARGEST_UNBUDGETED_CATEGORY: {
    domain: "BUDGET",
    actionType: "OPEN_BUDGET",
    actionLabel: "Add to Budget",
  },
  ACTUAL_SPENDING_RATE: {
    domain: "FINANCIAL_RISK",
    actionType: "OPEN_BUDGET",
    actionLabel: "Review Spending",
    groupKey: "FINANCIAL_PLAN:PRESSURE",
  },
  NEGATIVE_INCOME_RETENTION: {
    domain: "FINANCIAL_RISK",
    actionType: "OPEN_BUDGET",
    actionLabel: "Review Spending",
    groupKey: "FINANCIAL_PLAN:PRESSURE",
  },
  NEGATIVE_ACTUAL_POSITION: {
    domain: "FINANCIAL_RISK",
    actionType: "OPEN_BUDGET",
    actionLabel: "Review Plan",
    groupKey: "FINANCIAL_PLAN:PRESSURE",
  },
  DEBT_COMMITMENT: {
    domain: "DEBT",
    actionType: "OPEN_DEBTS",
    actionLabel: "Review Debt",
    groupKey: "DEBT:COMMITMENTS",
  },
  ESTIMATED_DEBT_INTEREST: {
    domain: "DEBT",
    actionType: "OPEN_DEBTS",
    actionLabel: "Review Debt",
    groupKey: "DEBT:INTEREST",
  },
  MONTHLY_BILLS: {
    domain: "BILLS",
    actionType: "OPEN_BILLS",
    actionLabel: "View Bills",
    groupKey: "BILLS:MONTHLY",
  },
  BILL_BURDEN: {
    domain: "BILLS",
    actionType: "OPEN_BILLS",
    actionLabel: "Review Bills",
    groupKey: "BILLS:MONTHLY",
  },
  AUTOPAY_COVERAGE: {
    domain: "BILLS",
    actionType: "OPEN_BILLS",
    actionLabel: "Review Bills",
    groupKey: "BILLS:AUTOPAY",
  },
  ACTIVE_GOAL_COMMITMENT: {
    domain: "GOALS",
    actionType: "OPEN_COACH",
    actionLabel: "Review Goal",
    groupKey: "GOALS:ACTIVE",
  },
  INCOME_COMMITMENT_RATE: {
    domain: "FINANCIAL_RISK",
    actionType: "OPEN_BUDGET",
    actionLabel: "Review Plan",
    groupKey: "FINANCIAL_PLAN:PRESSURE",
  },
  BUFFER_RATE: {
    domain: "FINANCIAL_RISK",
    actionType: "OPEN_BUDGET",
    actionLabel: "Review Buffer",
    groupKey: "FINANCIAL_PLAN:PRESSURE",
  },
  FIXED_MONTHLY_COMMITMENTS: {
    domain: "FINANCIAL_RISK",
    actionType: "OPEN_BUDGET",
    actionLabel: "Review Commitments",
    groupKey: "FINANCIAL_PLAN:PRESSURE",
  },
};

const getSeverityUrgency = (severity) => {
  switch (severity) {
    case "CRITICAL":
      return 95;
    case "WARNING":
      return 70;
    case "INFO":
      return 35;
    default:
      return 10;
  }
};

const getForecastCategoryById = (context, categoryId) =>
  categoryId
    ? ((context.forecast?.categoryForecast?.categories ?? []).find(
        (category) => category.categoryId === categoryId,
      ) ?? null)
    : null;

const getUnbudgetedForecastById = (context, categoryId) =>
  categoryId
    ? ((context.forecast?.unbudgetedForecast?.categories ?? []).find(
        (category) => category.categoryId === categoryId,
      ) ?? null)
    : null;

const getCategoryInsights = (context, categoryId) =>
  categoryId
    ? (context.insights?.insights ?? []).filter(
        (insight) => insight.entityId === categoryId,
      )
    : [];

const isCategoryInsightHandledByForecast = (context, insight) => {
  if (!insight?.entityId) return false;

  if (["CATEGORY_OVER_BUDGET", "CATEGORY_NEAR_LIMIT"].includes(insight.code)) {
    const forecast = getForecastCategoryById(context, insight.entityId);

    return Boolean(
      forecast && ["OVER_BUDGET", "HIGH"].includes(forecast.adjustedRisk),
    );
  }

  if (insight.code === "LARGEST_UNBUDGETED_CATEGORY") {
    return Boolean(getUnbudgetedForecastById(context, insight.entityId));
  }

  return false;
};

const getInsightGroupKey = (insight, config) => {
  if (config.groupKey) return config.groupKey;

  if (insight.entityId) {
    if (config.domain === "BUDGET") {
      return `BUDGET_CATEGORY:${insight.entityId}`;
    }
    if (config.domain === "DEBT") {
      return `DEBT:${insight.entityId}`;
    }
    if (config.domain === "GOALS") {
      return `GOAL:${insight.entityId}`;
    }
  }

  return `${config.domain}:${insight.code}`;
};

const buildInsightCandidates = (context) => {
  const candidates = [];

  for (const insight of context.insights?.insights ?? []) {
    const config = INSIGHT_CONFIG[insight.code];

    if (!config) continue;
    if (insight.severity === "POSITIVE") continue;
    if (isCategoryInsightHandledByForecast(context, insight)) continue;

    candidates.push({
      code: insight.code,
      domain: config.domain,
      severity: insight.severity,
      source: "INSIGHT",
      title: insight.title,
      message: insight.message,
      actionType: config.actionType,
      actionLabel: config.actionLabel,
      actionPayload: {
        insightCode: insight.code,
        entityId: insight.entityId ?? null,
        category: insight.category ?? null,
        period: insight.evidence?.period ?? context.period ?? null,
      },
      actionable: true,
      entityId: insight.entityId ?? null,
      groupKey: getInsightGroupKey(insight, config),
      confidence: 1,
      urgency: getSeverityUrgency(insight.severity),
      financialImpactPercentage: insight.percentage ?? 0,
      evidenceSources: ["INSIGHT", "PLANNING"],
      evidence: {
        insight,
        financialEvidence: insight.evidence ?? null,
      },
      relatedCodes: [insight.code],
    });
  }

  return candidates;
};

// ======================================================
// FINANCIAL SAFETY
// ======================================================

const evaluateIncreaseSafety = ({
  context,
  currentAmount,
  targetAmount,
  kind,
}) => {
  const current = toNumber(currentAmount);
  const target = toNumber(targetAmount);
  const increase = Math.max(target - current, 0);
  const expectedIncome = toNumber(context.planning?.planned?.expectedIncome);
  const currentBuffer = toNumber(context.planning?.planned?.remainingBuffer);

  const minimumHealthyBuffer =
    expectedIncome > 0 ? expectedIncome * (HEALTHY_BUFFER_PERCENTAGE / 100) : 0;

  const availableHeadroom = Math.max(currentBuffer - minimumHealthyBuffer, 0);

  const bufferAfterChange = currentBuffer - increase;
  const planningStatus = context.planning?.status ?? null;
  const forecastStatus =
    context.forecast?.adjustedForecastStatus ??
    context.forecast?.forecastStatus ??
    null;

  const forecastConfidence = context.forecast?.confidence ?? null;
  const periodState = context.forecast?.period?.state ?? null;

  let safe = true;
  let reason = null;

  if (kind === "GOAL" && target <= 0) {
    safe = false;
    reason = "the Goal does not currently require a monthly contribution";
  } else if (increase <= 0) {
    safe = false;
    reason = "the proposed increase is not greater than the current amount";
  } else if (periodState !== "CURRENT") {
    safe = false;
    reason = "financial changes are only proposed for the current month";
  } else if (planningStatus !== "HEALTHY") {
    safe = false;
    reason = `your current financial plan is ${planningStatus ?? "not healthy"}`;
  } else if (forecastStatus !== "HEALTHY") {
    safe = false;
    reason = `your monthly forecast is ${forecastStatus ?? "not healthy"}`;
  } else if (!SAFE_BUDGET_FORECAST_CONFIDENCE.has(forecastConfidence)) {
    safe = false;
    reason = "WalletWise does not yet have enough forecast confidence";
  } else if (expectedIncome <= 0) {
    safe = false;
    reason = "expected income is not configured";
  } else if (increase > availableHeadroom) {
    safe = false;
    reason = "the increase would use too much of the monthly financial buffer";
  } else if (bufferAfterChange < minimumHealthyBuffer) {
    safe = false;
    reason = "the increase would leave less than the healthy monthly buffer";
  }

  return {
    safe,
    reason,
    currentAmount: formatMoney(current),
    targetAmount: formatMoney(target),
    increase: formatMoney(increase),
    expectedIncome: formatMoney(expectedIncome),
    currentBuffer: formatMoney(currentBuffer),
    availableHeadroom: formatMoney(availableHeadroom),
    minimumHealthyBuffer: formatMoney(minimumHealthyBuffer),
    bufferAfterChange: formatMoney(bufferAfterChange),
    planningStatus,
    forecastStatus,
    forecastConfidence,
    periodState,
  };
};

const evaluateBudgetIncreaseSafety = (args) =>
  evaluateIncreaseSafety({ ...args, kind: "BUDGET" });

const evaluateGoalContributionSafety = (args) =>
  evaluateIncreaseSafety({ ...args, kind: "GOAL" });

// ======================================================
// FORECAST CANDIDATES
// ======================================================

const getCategoryCorrelation = (context, categoryId) => {
  const insights = getCategoryInsights(context, categoryId);
  const evidenceSources = ["FORECAST", "PLANNING"];

  if (insights.length > 0) evidenceSources.push("INSIGHT");

  return {
    insights,
    insightCodes: unique(insights.map((insight) => insight.code)),
    evidenceSources,
    source: insights.length > 0 ? "COMBINED" : "FORECAST",
  };
};

const buildForecastStatusCandidate = (context) => {
  const forecast = context.forecast;
  if (!forecast) return null;

  const status = forecast.adjustedForecastStatus ?? forecast.forecastStatus;

  if (!["SHORTFALL", "TIGHT"].includes(status)) return null;

  const shortfall = toNumber(forecast.summary?.projectedShortfall);
  const expectedIncome = toNumber(forecast.summary?.expectedIncome);

  const impactPercentage =
    expectedIncome > 0 ? (shortfall / expectedIncome) * 100 : 0;

  const severity = status === "SHORTFALL" ? "CRITICAL" : "WARNING";

  return {
    code: status === "SHORTFALL" ? "FORECAST_SHORTFALL" : "FORECAST_TIGHT",
    domain: "FINANCIAL_RISK",
    severity,
    source: "FORECAST",
    title:
      status === "SHORTFALL"
        ? "You are projected to end the month short"
        : "Your projected monthly buffer is tight",
    message:
      status === "SHORTFALL"
        ? `WalletWise projects a shortfall of approximately R${formatMoney(shortfall)} if the current pattern continues.`
        : `WalletWise projects only R${formatMoney(forecast.summary?.projectedRemaining)} remaining after expected spending and commitments.`,
    actionType: "OPEN_BUDGET",
    actionLabel: "Review Plan",
    actionPayload: {
      period: context.period,
      forecastStatus: status,
    },
    actionable: true,
    groupKey: "FINANCIAL_PLAN:PRESSURE",
    confidence:
      forecast.confidence === "HIGH"
        ? 0.95
        : forecast.confidence === "MEDIUM"
          ? 0.8
          : 0.65,
    urgency: severity === "CRITICAL" ? 95 : 70,
    financialImpactPercentage: impactPercentage,
    evidenceSources: ["FORECAST", "PLANNING"],
    evidence: {
      forecastStatus: status,
      summary: forecast.summary,
      confidence: forecast.confidence,
    },
    relatedCodes: [
      status === "SHORTFALL" ? "FORECAST_SHORTFALL" : "FORECAST_TIGHT",
    ],
  };
};

const buildForecastCategoryCandidates = (context) => {
  const categories = context.forecast?.categoryForecast?.categories ?? [];
  const expectedIncome = toNumber(context.planning?.planned?.expectedIncome);

  return categories
    .filter((category) =>
      ["OVER_BUDGET", "HIGH"].includes(category.adjustedRisk),
    )
    .map((category) => {
      const currentBudget = toNumber(category.budget);
      const projectedAmount = Math.max(
        toNumber(category.adjustedProjected),
        toNumber(category.spentSoFar),
      );

      const projectedOverspend = Math.max(projectedAmount - currentBudget, 0);

      const severity =
        category.adjustedRisk === "OVER_BUDGET" ? "CRITICAL" : "WARNING";

      const correlation = getCategoryCorrelation(context, category.categoryId);

      const safety = evaluateBudgetIncreaseSafety({
        context,
        currentAmount: currentBudget,
        targetAmount: projectedAmount,
      });

      const canChangeBudget =
        Boolean(category.categoryId) && projectedOverspend > 0 && safety.safe;

      const impactPercentage =
        expectedIncome > 0 ? (projectedOverspend / expectedIncome) * 100 : 0;

      const title = canChangeBudget
        ? `Increase ${category.category} budget to R${formatMoney(projectedAmount)}?`
        : category.adjustedRisk === "OVER_BUDGET"
          ? `${category.category} is projected over budget`
          : `${category.category} is projected close to its limit`;

      let message;

      if (canChangeBudget) {
        message =
          `${category.category} is projected to exceed its R${formatMoney(currentBudget)} budget by about R${formatMoney(projectedOverspend)}. ` +
          `Your plan can absorb the increase while keeping at least R${safety.minimumHealthyBuffer} as the monthly safety buffer.`;
      } else if (projectedOverspend > 0) {
        message =
          `${category.category} is projected to exceed its budget by approximately R${formatMoney(projectedOverspend)}. ` +
          `WalletWise is not proposing an automatic increase because ${safety.reason ?? "the wider financial plan should be reviewed first"}.`;
      } else {
        message = `${category.category} is projected to use ${category.adjustedUsagePercentage}% of its budget.`;
      }

      return {
        code: "FORECAST_CATEGORY_RISK",
        domain: "BUDGET",
        severity,
        source: correlation.source,
        title,
        message,
        actionType: canChangeBudget ? "SET_CATEGORY_BUDGET" : "OPEN_BUDGET",
        actionLabel: canChangeBudget ? "Apply Budget" : "Review Budget",
        actionPayload: canChangeBudget
          ? {
              year: context.period.year,
              month: context.period.month,
              categoryId: category.categoryId,
              expectedCurrentAmount: formatMoney(currentBudget),
              plannedAmount: formatMoney(projectedAmount),
            }
          : {
              categoryId: category.categoryId,
              category: category.category,
              period: context.period,
            },
        actionable: true,
        entityId: category.categoryId,
        groupKey: `BUDGET_CATEGORY:${category.categoryId}`,
        confidence:
          context.forecast?.confidence === "HIGH"
            ? 0.95
            : context.forecast?.confidence === "MEDIUM"
              ? 0.8
              : 0.65,
        urgency: canChangeBudget ? 95 : severity === "CRITICAL" ? 85 : 60,
        financialImpactPercentage: impactPercentage,
        evidenceSources: correlation.evidenceSources,
        evidence: {
          categoryForecast: category,
          categoryInsights: correlation.insights,
          budgetChangeSafety: safety,
          proposedBudgetChange: canChangeBudget
            ? {
                from: formatMoney(currentBudget),
                to: formatMoney(projectedAmount),
                increase: formatMoney(projectedOverspend),
              }
            : null,
        },
        relatedCodes: unique([
          "FORECAST_CATEGORY_RISK",
          ...correlation.insightCodes,
        ]),
      };
    });
};

const buildUnbudgetedCategoryCandidates = (context) => {
  const categories = context.forecast?.unbudgetedForecast?.categories ?? [];
  const expectedIncome = toNumber(context.planning?.planned?.expectedIncome);

  return categories
    .filter(
      (category) =>
        category.categoryId && toNumber(category.adjustedProjected) > 0,
    )
    .map((category) => {
      const targetAmount = Math.max(
        toNumber(category.adjustedProjected),
        toNumber(category.spentSoFar),
      );

      const correlation = getCategoryCorrelation(context, category.categoryId);

      const safety = evaluateBudgetIncreaseSafety({
        context,
        currentAmount: 0,
        targetAmount,
      });

      const canAddToBudget = safety.safe;
      const impactPercentage =
        expectedIncome > 0 ? (targetAmount / expectedIncome) * 100 : 0;

      return {
        code: "FORECAST_UNBUDGETED_CATEGORY",
        domain: "BUDGET",
        severity: canAddToBudget ? "WARNING" : "INFO",
        source: correlation.source,
        title: canAddToBudget
          ? `Add ${category.category} to your Budget at R${formatMoney(targetAmount)}?`
          : `${category.category} has spending but no Budget allocation`,
        message: canAddToBudget
          ? `WalletWise projects about R${formatMoney(targetAmount)} of ${category.category} spending this month. Your financial plan has enough safe buffer to add this category without making the plan tight.`
          : `WalletWise projects about R${formatMoney(targetAmount)} of ${category.category} spending this month. An automatic allocation is not recommended because ${safety.reason ?? "the wider financial plan should be reviewed first"}.`,
        actionType: canAddToBudget ? "SET_CATEGORY_BUDGET" : "OPEN_BUDGET",
        actionLabel: canAddToBudget ? "Add to Budget" : "Review Budget",
        actionPayload: canAddToBudget
          ? {
              year: context.period.year,
              month: context.period.month,
              categoryId: category.categoryId,
              expectedCurrentAmount: "0.00",
              plannedAmount: formatMoney(targetAmount),
            }
          : {
              categoryId: category.categoryId,
              category: category.category,
              period: context.period,
            },
        actionable: true,
        entityId: category.categoryId,
        groupKey: `BUDGET_CATEGORY:${category.categoryId}`,
        confidence:
          context.forecast?.confidence === "HIGH"
            ? 0.95
            : context.forecast?.confidence === "MEDIUM"
              ? 0.8
              : 0.65,
        urgency: canAddToBudget ? 75 : 45,
        financialImpactPercentage: impactPercentage,
        evidenceSources: correlation.evidenceSources,
        evidence: {
          unbudgetedForecast: category,
          categoryInsights: correlation.insights,
          budgetChangeSafety: safety,
          proposedBudgetChange: canAddToBudget
            ? {
                from: "0.00",
                to: formatMoney(targetAmount),
                increase: formatMoney(targetAmount),
              }
            : null,
        },
        relatedCodes: unique([
          "FORECAST_UNBUDGETED_CATEGORY",
          ...correlation.insightCodes,
        ]),
      };
    });
};

const buildForecastDebtCandidates = (context) =>
  (context.forecast?.debtForecasts ?? [])
    .filter((debt) => debt.balanceDirection === "INCREASING")
    .map((debt) => ({
      code: "DEBT_BALANCE_INCREASING",
      domain: "DEBT",
      severity: "WARNING",
      source: "FORECAST",
      title: `${debt.name} may increase next month`,
      message: `The projected balance is R${formatMoney(debt.adjustedProjectedNextBalance)}, compared with the current R${formatMoney(debt.currentBalance)}.`,
      actionType: "OPEN_DEBTS",
      actionLabel: "Review Debt",
      actionPayload: { debtId: debt.debtId },
      actionable: true,
      entityId: debt.debtId,
      groupKey: `DEBT:${debt.debtId}`,
      confidence: 0.9,
      urgency: 75,
      financialImpactPercentage: 0,
      evidenceSources: ["FORECAST", "PLANNING"],
      evidence: { debtForecast: debt },
      relatedCodes: ["DEBT_BALANCE_INCREASING"],
    }));

const buildForecastGoalCandidates = (context) => {
  const planningGoals = context.planning?.goals?.goals ?? [];
  const forecastGoals = context.forecast?.goalForecasts ?? [];
  const expectedIncome = toNumber(context.planning?.planned?.expectedIncome);
  const candidates = [];

  for (const goal of planningGoals) {
    const goalId = goal.id;
    if (!goalId) continue;

    const status = String(goal.status ?? "").toUpperCase();
    if (status === "COMPLETED") continue;

    const forecastGoal =
      forecastGoals.find((candidate) => candidate.goalId === goalId) ?? null;

    const requiredContribution = toNumber(goal.requiredMonthlyContribution);

    const hasExplicitPlan =
      goal.plannedMonthlyContribution !== null &&
      goal.plannedMonthlyContribution !== undefined;

    const currentContribution = hasExplicitPlan
      ? toNumber(goal.plannedMonthlyContribution)
      : toNumber(
          goal.effectiveMonthlyContribution ?? goal.requiredMonthlyContribution,
        );

    const increase = Math.max(requiredContribution - currentContribution, 0);

    if (status === "PAST_DUE") {
      candidates.push({
        code: "GOAL_PAST_DUE",
        domain: "GOALS",
        severity: "WARNING",
        source: "FORECAST",
        title: `${goal.name} is past its target date`,
        message: `There is still R${formatMoney(goal.remainingAmount)} remaining for ${goal.name}. The Goal should be reviewed before changing its monthly contribution.`,
        actionType: "OPEN_COACH",
        actionLabel: "Review Goal",
        actionPayload: {
          goalId,
          prompt: `Help me review my ${goal.name} goal because its target date has passed.`,
        },
        actionable: true,
        entityType: "GOAL",
        entityId: goalId,
        groupKey: `GOAL:${goalId}`,
        confidence: 0.85,
        urgency: 85,
        financialImpactPercentage:
          expectedIncome > 0
            ? (requiredContribution / expectedIncome) * 100
            : 0,
        evidenceSources: ["FORECAST", "PLANNING"],
        evidence: {
          goal,
          goalForecast: forecastGoal,
          reason: "PAST_DUE",
        },
        relatedCodes: ["GOAL_PAST_DUE"],
      });
      continue;
    }

    if (requiredContribution <= 0 || increase <= 0) {
      continue;
    }

    const safety = evaluateGoalContributionSafety({
      context,
      currentAmount: currentContribution,
      targetAmount: requiredContribution,
    });

    const canUpdateContribution = status === "IN_PROGRESS" && safety.safe;

    const impactPercentage =
      expectedIncome > 0 ? (increase / expectedIncome) * 100 : 0;

    const base = {
      domain: "GOALS",
      severity: "WARNING",
      source: "FORECAST",
      actionable: true,
      entityType: "GOAL",
      entityId: goalId,
      groupKey: `GOAL:${goalId}`,
      confidence:
        context.forecast?.confidence === "HIGH"
          ? 0.95
          : context.forecast?.confidence === "MEDIUM"
            ? 0.8
            : 0.65,
      financialImpactPercentage: impactPercentage,
      evidenceSources: ["FORECAST", "PLANNING"],
    };

    if (canUpdateContribution) {
      candidates.push({
        ...base,
        code: "GOAL_CONTRIBUTION_BELOW_REQUIRED",
        title: `Increase ${goal.name} contribution to R${formatMoney(requiredContribution)}?`,
        message:
          `${goal.name} currently has R${formatMoney(currentContribution)} planned per month, but about R${formatMoney(requiredContribution)} is required to stay on target. ` +
          `The R${formatMoney(increase)} increase still leaves approximately R${safety.bufferAfterChange} of monthly buffer.`,
        actionType: "UPDATE_GOAL_CONTRIBUTION",
        actionLabel: "Update Goal",
        actionPayload: {
          goalId,
          expectedCurrentAmount: formatMoney(currentContribution),
          plannedMonthlyContribution: formatMoney(requiredContribution),
        },
        urgency: 75,
        evidence: {
          goal,
          goalForecast: forecastGoal,
          contributionChange: {
            from: formatMoney(currentContribution),
            to: formatMoney(requiredContribution),
            increase: formatMoney(increase),
          },
          goalContributionSafety: safety,
        },
        relatedCodes: ["GOAL_CONTRIBUTION_BELOW_REQUIRED"],
      });
    } else {
      candidates.push({
        ...base,
        code: "GOAL_CONTRIBUTION_REVIEW_REQUIRED",
        title: `${goal.name} needs a higher monthly contribution`,
        message:
          `${goal.name} currently has R${formatMoney(currentContribution)} planned per month, while about R${formatMoney(requiredContribution)} is required. ` +
          `WalletWise is not increasing it automatically because ${safety.reason ?? "the wider financial plan should be reviewed first"}.`,
        actionType: "OPEN_COACH",
        actionLabel: "Review Goal",
        actionPayload: {
          goalId,
          prompt:
            `Help me adjust my ${goal.name} goal. ` +
            `I currently plan R${formatMoney(currentContribution)} per month but need about R${formatMoney(requiredContribution)} to stay on target.`,
        },
        urgency: 65,
        evidence: {
          goal,
          goalForecast: forecastGoal,
          contributionGap: {
            current: formatMoney(currentContribution),
            required: formatMoney(requiredContribution),
            difference: formatMoney(increase),
          },
          goalContributionSafety: safety,
        },
        relatedCodes: ["GOAL_CONTRIBUTION_REVIEW_REQUIRED"],
      });
    }
  }

  return candidates;
};

const buildForecastCandidates = (context) => {
  const candidates = [];
  const status = buildForecastStatusCandidate(context);

  if (status) candidates.push(status);

  candidates.push(...buildForecastCategoryCandidates(context));
  candidates.push(...buildUnbudgetedCategoryCandidates(context));
  candidates.push(...buildForecastDebtCandidates(context));
  candidates.push(...buildForecastGoalCandidates(context));

  return candidates;
};

// ======================================================
// PYTHON RECURRING CANDIDATES
// ======================================================

const getPlanningBills = (context) => {
  const bills = context.planning?.bills;
  if (!bills) return [];
  if (Array.isArray(bills.bills)) return bills.bills;
  if (Array.isArray(bills.items)) return bills.items;
  return [];
};

const getContextTransactions = (context) => {
  const transactions = context.transactions?.items;
  return Array.isArray(transactions) ? transactions : [];
};

const hasExistingBillForMerchant = (context, merchantName) => {
  const target = normalizeText(merchantName);
  if (!target) return false;

  return getPlanningBills(context).some((bill) => {
    const names = [bill.name, bill.merchantName, bill.merchant?.name]
      .map(normalizeText)
      .filter(Boolean);

    return names.some(
      (name) =>
        name === target || name.includes(target) || target.includes(name),
    );
  });
};

const findTransactionForMerchant = (context, merchantName) => {
  const target = normalizeText(merchantName);
  if (!target) return null;

  return (
    getContextTransactions(context)
      .filter((transaction) => {
        const values = [
          transaction.merchant?.name,
          transaction.merchantName,
          transaction.description,
        ]
          .map(normalizeText)
          .filter(Boolean);

        return values.some(
          (value) =>
            value === target ||
            value.includes(target) ||
            target.includes(value),
        );
      })
      .sort(
        (first, second) => new Date(second.bookedAt) - new Date(first.bookedAt),
      )[0] ?? null
  );
};

const findTransactionForPythonSuggestion = (
  context,
  suggestion,
  merchantName,
) => {
  const ids = Array.isArray(suggestion?.evidence?.transactionIds)
    ? suggestion.evidence.transactionIds
    : [];

  if (ids.length > 0) {
    const idSet = new Set(ids.map(String));

    const matches = getContextTransactions(context)
      .filter(
        (transaction) => transaction?.id && idSet.has(String(transaction.id)),
      )
      .sort(
        (first, second) => new Date(second.bookedAt) - new Date(first.bookedAt),
      );

    if (matches.length > 0) return matches[0];
  }

  return findTransactionForMerchant(context, merchantName);
};

const normalizePythonConfidence = (value) => {
  if (typeof value === "number") return clamp(value, 0, 1);

  switch (String(value ?? "").toUpperCase()) {
    case "VERY_STRONG":
      return 0.98;
    case "STRONG":
    case "HIGH":
      return 0.9;
    case "GOOD":
      return 0.8;
    case "MEDIUM":
      return 0.75;
    case "POSSIBLE":
      return 0.65;
    case "LOW":
      return 0.55;
    default:
      return 0.7;
  }
};

const normalizeBillFrequency = (value) => {
  const frequency = String(value ?? "MONTHLY").toUpperCase();

  if (["ONCE", "MONTHLY", "QUARTERLY", "YEARLY"].includes(frequency)) {
    return frequency;
  }

  if (frequency.includes("MONTH")) return "MONTHLY";
  if (frequency.includes("YEAR") || frequency.includes("ANNUAL")) {
    return "YEARLY";
  }
  if (frequency.includes("QUART")) return "QUARTERLY";

  return "MONTHLY";
};

const normalizePythonAmountType = (suggestion) => {
  if (suggestion?.amountType === "VARIABLE") return "VARIABLE";
  if (suggestion?.amountType === "FIXED") return "FIXED";

  if (suggestion?.evidence?.isAmountConsistent === false) {
    return "VARIABLE";
  }

  return "FIXED";
};

const getPythonExpectedAmount = (suggestion) =>
  toNumber(
    suggestion?.expectedAmount ??
      suggestion?.suggestedAmount ??
      suggestion?.evidence?.averageAmount ??
      suggestion?.amount ??
      suggestion?.averageAmount ??
      suggestion?.predictedAmount ??
      0,
  );

const getPythonTransactionIds = (suggestion) => {
  if (!Array.isArray(suggestion?.evidence?.transactionIds)) {
    return [];
  }

  return unique(
    suggestion.evidence.transactionIds
      .map((id) => String(id ?? "").trim())
      .filter(Boolean),
  );
};

const buildPythonCandidates = (context) => {
  const candidates = [];

  for (const suggestion of context.python?.suggestions ?? []) {
    if (suggestion?.type && suggestion.type !== "RECURRING_PAYMENT") {
      continue;
    }

    const merchantName = String(
      suggestion.merchant ?? suggestion.merchantName ?? suggestion.name ?? "",
    ).trim();

    if (!merchantName) continue;
    if (hasExistingBillForMerchant(context, merchantName)) continue;

    const expectedAmount = getPythonExpectedAmount(suggestion);
    if (expectedAmount <= 0) continue;

    const amountType = normalizePythonAmountType(suggestion);

    const matchedTransaction = findTransactionForPythonSuggestion(
      context,
      suggestion,
      merchantName,
    );

    const predictedNextDate =
      suggestion.predictedNextDate ?? suggestion.nextDate ?? null;

    const frequency = normalizeBillFrequency(suggestion.frequency);
    const confidence = normalizePythonConfidence(suggestion.confidence);
    const confidenceLevel = suggestion.confidenceLevel ?? null;
    const daysUntilDue = Number(suggestion.daysUntilDue ?? 30);

    const urgency = Number.isFinite(daysUntilDue)
      ? clamp(100 - Math.max(daysUntilDue, 0) * 3, 20, 100)
      : 40;

    const transactionIds = getPythonTransactionIds(suggestion);
    const evidenceSources = matchedTransaction
      ? ["PYTHON", "TRANSACTION"]
      : ["PYTHON"];

    const merchantGroupKey = normalizeText(
      suggestion.merchantKey ?? merchantName,
    );

    if (!merchantGroupKey) continue;

    candidates.push({
      code: "RECURRING_PAYMENT_DETECTED",
      domain: "RECURRING",
      severity:
        Number.isFinite(daysUntilDue) && daysUntilDue <= 7 ? "WARNING" : "INFO",
      source: "PYTHON",
      title: `Add ${merchantName} as a bill?`,
      message: predictedNextDate
        ? `WalletWise detected a recurring payment of about R${formatMoney(expectedAmount)} to ${merchantName}. The next payment is predicted around ${predictedNextDate}.`
        : `WalletWise detected a recurring payment of about R${formatMoney(expectedAmount)} to ${merchantName}.`,
      actionType: "CREATE_BILL",
      actionLabel: "Add Bill",
      actionPayload: {
        name: merchantName,
        expectedAmount: formatMoney(expectedAmount),
        amountType,
        frequency,
        startDate: predictedNextDate ?? context.period.referenceDate,
        categoryId: matchedTransaction?.categoryId ?? null,
        merchantId: matchedTransaction?.merchantId ?? null,
        autoPay: false,
      },
      actionable: true,
      entityType: matchedTransaction?.merchantId ? "MERCHANT" : null,
      entityId: matchedTransaction?.merchantId ?? null,
      groupKey: `RECURRING:${merchantGroupKey}`,
      confidence,
      urgency,
      financialImpactPercentage: 0,
      evidenceSources,
      evidence: {
        pythonSuggestion: suggestion,
        pythonEvidence: suggestion.evidence ?? null,
        merchantKey: suggestion.merchantKey ?? null,
        confidenceLevel,
        amountType,
        predictedNextDate,
        daysUntilDue: Number.isFinite(daysUntilDue) ? daysUntilDue : null,
        transactionIds,
        matchedTransactionId: matchedTransaction?.id ?? null,
        matchedMerchantId: matchedTransaction?.merchantId ?? null,
        matchedCategoryId: matchedTransaction?.categoryId ?? null,
      },
      relatedCodes: ["RECURRING_PAYMENT_DETECTED"],
    });
  }

  return candidates;
};

const buildOngoingCandidates = (context) => [
  ...buildInsightCandidates(context),
  ...buildForecastCandidates(context),
  ...buildPythonCandidates(context),
];

// ======================================================
// PERSISTENCE
// ======================================================

const getOngoingSuggestionType = (candidate) => {
  if (
    candidate.actionType === "CREATE_BILL" ||
    candidate.domain === "RECURRING"
  ) {
    return "RECURRING_BILL";
  }

  if (candidate.domain === "BUDGET") return "BUDGET_ADJUSTMENT";
  if (candidate.domain === "GOALS") return "GOAL_ADJUSTMENT";
  if (candidate.domain === "DEBT") return "DEBT_ADJUSTMENT";
  return "QUICK_ACTION";
};

const getPeriodKey = (period) =>
  `${period.year}-${String(period.month).padStart(2, "0")}`;

const getOngoingDedupeKey = (period, candidate) =>
  `ONGOING:${getPeriodKey(period)}:${candidate.groupKey}`;

const getOngoingExpiry = (period) =>
  new Date(Date.UTC(period.year, period.month, 1, 0, 0, 0, 0));

const persistOngoingSuggestion = async ({ workspaceId, period, candidate }) => {
  const dedupeKey = getOngoingDedupeKey(period, candidate);

  const existing = await suggestionRepository.findByDedupeKey(
    workspaceId,
    dedupeKey,
  );

  if (
    existing &&
    ["ACCEPTED", "APPLIED", "DISMISSED"].includes(existing.status)
  ) {
    return mapSuggestion(existing);
  }

  const data = {
    source: candidate.source,
    type: getOngoingSuggestionType(candidate),
    surface: ONGOING_SURFACE,
    priority: Math.max(Math.round(candidate.priorityScore ?? 0), 0),
    score: Number(candidate.priorityScore ?? 0),
    confidence: candidate.confidence ?? null,
    title: candidate.title,
    message: candidate.message,
    actionType: candidate.actionType,
    actionLabel: candidate.actionLabel ?? null,
    actionPayload: candidate.actionPayload ?? null,
    evidence: {
      domain: candidate.domain,
      severity: candidate.severity,
      rank: candidate.rank,
      groupKey: candidate.groupKey,
      entityType: candidate.entityType ?? null,
      entityId: candidate.entityId ?? null,
      urgency: candidate.urgency ?? 0,
      financialImpactPercentage: candidate.financialImpactPercentage ?? 0,
      evidenceSources: candidate.evidenceSources ?? [],
      relatedCodes: candidate.relatedCodes ?? [],
      priorityBreakdown: candidate.priorityBreakdown ?? null,
      details: candidate.evidence ?? null,
      period,
    },
    expiresAt: getOngoingExpiry(period),
  };

  if (existing) {
    if (existing.status === "EXPIRED") {
      if (data.expiresAt <= new Date()) {
        return mapSuggestion(existing);
      }

      const reopened = await suggestionRepository.reactivateExpired(
        workspaceId,
        existing.id,
        data,
      );

      return mapSuggestion(
        reopened ??
          (await suggestionRepository.findById(workspaceId, existing.id)),
      );
    }

    const updated = await suggestionRepository.updateIfMutable(
      workspaceId,
      existing.id,
      data,
    );

    return mapSuggestion(
      updated ??
        (await suggestionRepository.findById(workspaceId, existing.id)),
    );
  }

  try {
    const created = await suggestionRepository.create(workspaceId, {
      ...data,
      status: "PENDING",
      dedupeKey,
    });

    return mapSuggestion(created);
  } catch (error) {
    if (error?.code !== "P2002") throw error;

    const raced = await suggestionRepository.findByDedupeKey(
      workspaceId,
      dedupeKey,
    );

    if (!raced) throw error;
    return mapSuggestion(raced);
  }
};

const expireStaleOngoingSuggestions = async ({
  workspaceId,
  period,
  activeDedupeKeys,
}) =>
  suggestionRepository.expireStaleOngoingForPeriod(
    workspaceId,
    period,
    activeDedupeKeys,
  );

// ======================================================
// PERSONALIZATION
// ======================================================

const loadActivitySummarySafely = async ({
  workspaceId,
  userId,
  lookbackDays = DEFAULT_ACTIVITY_LOOKBACK_DAYS,
}) => {
  if (!userId) return null;

  try {
    return await userActivityService.getActivitySummary(workspaceId, userId, {
      lookbackDays,
    });
  } catch (error) {
    if (error?.statusCode === 401 || error?.statusCode === 403) {
      throw error;
    }

    console.warn(
      "WalletWise User Activity personalization unavailable:",
      error?.message ?? error,
    );

    return null;
  }
};

const buildPersonalizationCandidate = (suggestion) => ({
  domain: suggestion?.evidence?.domain ?? null,
  actionType: suggestion.actionType ?? null,
  actionPayload: suggestion.actionPayload ?? null,
  entityType: suggestion?.evidence?.entityType ?? null,
  entityId: suggestion?.evidence?.entityId ?? null,
});

const personalizePersistedSuggestions = ({
  suggestions,
  activitySummary,
  limit,
}) => {
  const requestedLimit = clamp(limit, 1, 100);

  if (!activitySummary) {
    return suggestions.slice(0, requestedLimit).map((suggestion) => ({
      ...suggestion,
      ranking: {
        baseScore: Number(suggestion.score ?? 0),
        personalizationScore: 0,
        personalizedScore: Number(suggestion.score ?? 0),
        personalized: false,
      },
    }));
  }

  const personalized = suggestions.map((suggestion) => {
    const candidate = buildPersonalizationCandidate(suggestion);

    const personalization = suggestionPriorityService.getPersonalizationScore(
      candidate,
      activitySummary,
    );

    const repetition = activitySummary.personalization
      ?.repetitionBySuggestionId?.[suggestion.id] ?? {
      dismissalCount: 0,
      recentlyShownCount: 0,
    };

    const severity = suggestion.evidence?.severity ?? "INFO";

    const repetitionPenalty =
      typeof suggestionPriorityService.getRepetitionPenalty === "function"
        ? suggestionPriorityService.getRepetitionPenalty(repetition, severity)
        : 0;

    const baseScore = Number(suggestion.score ?? 0);
    const personalizedScore =
      baseScore + Number(personalization.total ?? 0) - repetitionPenalty;

    return {
      ...suggestion,
      ranking: {
        baseScore,
        personalizationScore: personalization.total,
        repetitionPenalty,
        repetition,
        personalizedScore,
        personalized: true,
        personalization,
      },
    };
  });

  personalized.sort((first, second) => {
    const scoreDifference =
      second.ranking.personalizedScore - first.ranking.personalizedScore;

    if (scoreDifference !== 0) return scoreDifference;

    const baseDifference = Number(second.score ?? 0) - Number(first.score ?? 0);

    if (baseDifference !== 0) return baseDifference;

    const priorityDifference =
      Number(second.priority ?? 0) - Number(first.priority ?? 0);

    if (priorityDifference !== 0) return priorityDifference;

    return String(first.title ?? "").localeCompare(String(second.title ?? ""));
  });

  return personalized.slice(0, requestedLimit);
};

// ======================================================
// REFRESH AND RETRIEVAL
// ======================================================

const refreshOngoingSuggestions = async (
  workspaceId,
  {
    referenceDate = null,
    transactionLookbackMonths = 12,
    limit = DEFAULT_ONGOING_LIMIT,
  } = {},
) => {
  const context = await suggestionContextService.buildOngoingSuggestionContext(
    workspaceId,
    { referenceDate, transactionLookbackMonths },
  );

  const candidates = buildOngoingCandidates(context);
  const requestedLimit = clamp(limit, 1, 50);
  const persistenceLimit = clamp(
    Math.max(requestedLimit, ONGOING_PERSISTENCE_POOL_LIMIT),
    1,
    50,
  );

  const ranking = suggestionPriorityService.rankSuggestionCandidates(
    candidates,
    {
      limit: persistenceLimit,
      includePositive: false,
    },
  );

  const persisted = [];
  const activeDedupeKeys = new Set();

  for (const candidate of ranking.suggestions) {
    const dedupeKey = getOngoingDedupeKey(context.period, candidate);

    activeDedupeKeys.add(dedupeKey);

    const suggestion = await persistOngoingSuggestion({
      workspaceId,
      period: context.period,
      candidate,
    });

    if (["APPLIED", "DISMISSED", "EXPIRED"].includes(suggestion.status)) {
      continue;
    }

    persisted.push(suggestion);
  }

  // An unavailable Python service does not mean recurring
  // patterns have stopped existing. Preserve their prior evidence.
  if (context.python?.available === false) {
    const previous = await suggestionRepository.findAll(workspaceId, {
      status: "PENDING",
      surface: ONGOING_SURFACE,
      period: context.period,
      limit: 500,
    });

    for (const item of previous) {
      if (
        item.source === "PYTHON" ||
        item.evidence?.evidenceSources?.includes("PYTHON")
      ) {
        activeDedupeKeys.add(item.dedupeKey);
      }
    }
  }

  await expireStaleOngoingSuggestions({
    workspaceId,
    period: context.period,
    activeDedupeKeys,
  });

  const visible = persisted.slice(0, requestedLimit);

  return {
    period: context.period,
    context:
      suggestionContextService.summarizeOngoingSuggestionContext(context),
    ranking: {
      totalCandidates: ranking.totalCandidates,
      eligibleCandidates: ranking.eligibleCandidates,
      collapsedCandidates: ranking.collapsedCandidates,
      persistedCandidateCount: ranking.selectedCount,
      selectedCount: visible.length,
      personalized: false,
    },
    count: visible.length,
    persistedCount: persisted.length,
    suggestions: visible,
  };
};

const getOngoingSuggestions = async (
  workspaceId,
  {
    userId = null,
    status = "PENDING",
    limit = 20,
    period = null,
    activityLookbackDays = DEFAULT_ACTIVITY_LOOKBACK_DAYS,
  } = {},
) => {
  const requestedLimit = clamp(limit, 1, 100);
  const poolLimit = clamp(
    Math.max(requestedLimit * 3, ONGOING_PERSISTENCE_POOL_LIMIT),
    requestedLimit,
    100,
  );

  const suggestions = period
    ? await suggestionRepository.findOngoingForPeriod(workspaceId, period, {
        status,
        limit: poolLimit,
      })
    : await suggestionRepository.findCurrentOngoing(workspaceId, {
        status,
        limit: poolLimit,
      });

  const mapped = suggestions.map(mapSuggestion);

  if (!userId) {
    return personalizePersistedSuggestions({
      suggestions: mapped,
      activitySummary: null,
      limit: requestedLimit,
    });
  }

  const activitySummary = await loadActivitySummarySafely({
    workspaceId,
    userId,
    lookbackDays: activityLookbackDays,
  });

  return personalizePersistedSuggestions({
    suggestions: mapped,
    activitySummary,
    limit: requestedLimit,
  });
};

const listSuggestions = async (workspaceId, query = {}) => {
  const suggestions = await suggestionRepository.findAll(workspaceId, query);
  return suggestions.map(mapSuggestion);
};

const getSuggestion = async (workspaceId, suggestionId) => {
  const suggestion = await suggestionRepository.findById(
    workspaceId,
    suggestionId,
  );

  if (!suggestion) {
    const error = new Error("Suggestion not found.");
    error.statusCode = 404;
    throw error;
  }

  return mapSuggestion(suggestion);
};

const getImportSuggestions = async (workspaceId, importBatchId) => {
  const suggestions = await suggestionRepository.findForImportBatch(
    workspaceId,
    importBatchId,
  );

  return suggestions.map(mapSuggestion);
};

export async function generateWalletWiseSuggestions({
  transactions,
  referenceDate,
} = {}) {
  if (!Array.isArray(transactions) || transactions.length === 0) {
    throw new SuggestionServiceError(
      "At least one transaction is required.",
      422,
    );
  }

  const pythonClient = getPythonClient();

  return pythonClient({
    transactions,
    referenceDate,
  });
}

const suggestionService = {
  createImportSuggestions,
  getImportSuggestions,
  refreshOngoingSuggestions,
  getOngoingSuggestions,
  listSuggestions,
  getSuggestion,
  generateWalletWiseSuggestions,
};

export {
  createImportSuggestions,
  getImportSuggestions,
  refreshOngoingSuggestions,
  getOngoingSuggestions,
  listSuggestions,
  getSuggestion,
};

export default suggestionService;
