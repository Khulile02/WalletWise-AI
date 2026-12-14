// WALLETWISE SUGGESTION PRIORITY SERVICE
// Pure scoring only: no database, Python, finance, or network imports.
// User Activity adjusts relevance; it never becomes financial evidence.

const DOMAIN_PRIORITY = Object.freeze({
  FINANCIAL_RISK: 1000,
  BILLS: 900,
  DEBT: 850,
  GOALS: 800,
  BUDGET: 750,
  FORECAST: 700,
  RECURRING: 600,
  OPTIMIZATION: 500,
  USER_ACTIVITY: 300,
});

const SEVERITY_SCORE = Object.freeze({
  CRITICAL: 160,
  WARNING: 100,
  INFO: 40,
  POSITIVE: 10,
});

const SOURCE_SCORE = Object.freeze({
  INSIGHT: 50,
  PLANNING: 50,
  FORECAST: 40,
  PYTHON: 30,
  TRANSACTION: 30,
  USER_ACTIVITY: 15,
  COMBINED: 70,
});

const PERSONALIZATION_LIMITS = Object.freeze({
  DOMAIN: 15,
  ACTION: 5,
  ENTITY: 10,
  TOTAL: 30,
});

const clamp = (value, min, max) => {
  const number = Number(value);
  return Number.isFinite(number) ? Math.min(Math.max(number, min), max) : min;
};

const numberOr = (value, fallback = 0) => {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
};

const unique = (items) => [...new Set((items ?? []).filter(Boolean))];

const normalizeEvidenceSources = (candidate) =>
  unique([
    candidate.source,
    ...(Array.isArray(candidate.evidenceSources)
      ? candidate.evidenceSources
      : []),
  ]);

const getFinancialEvidenceSources = (sources) =>
  unique(sources).filter(
    (source) => !["USER_ACTIVITY", "COMBINED"].includes(source),
  );

// Evidence families prevent counting the same underlying
// financial information as multiple independent confirmations.
const getEvidenceFamilies = (sources) =>
  unique(
    getFinancialEvidenceSources(sources).map((source) => {
      if (source === "INSIGHT" || source === "PLANNING") {
        return "FINANCIAL_FACTS";
      }

      if (source === "FORECAST") {
        return "FORECAST_MODEL";
      }

      if (source === "PYTHON" || source === "TRANSACTION") {
        return "TRANSACTION_PATTERNS";
      }

      return source;
    }),
  );

const getCorrelationScore = (sources) => {
  const count = getEvidenceFamilies(sources).length;

  if (count >= 3) return 75;
  if (count === 2) return 35;
  return 0;
};

const getConfidenceScore = (value) => Math.round(clamp(value, 0, 1) * 60);

const getUrgencyScore = (value) => Math.round(clamp(value, 0, 100));

const getFinancialImpactScore = (value) =>
  Math.round(clamp(Math.abs(numberOr(value)), 0, 100));

const getRepetitionSignals = (candidate) => ({
  dismissalCount: numberOr(
    candidate.dismissalCount ?? candidate.userActivity?.dismissalCount ?? 0,
  ),
  recentlyShownCount: numberOr(
    candidate.recentlyShownCount ??
      candidate.userActivity?.recentlyShownCount ??
      0,
  ),
});

// Repetition can demote low-value cards without burying critical risk.
const getRepetitionPenalty = (
  { dismissalCount = 0, recentlyShownCount = 0 } = {},
  severity = "INFO",
) => {
  const raw =
    clamp(dismissalCount, 0, 10) * 35 + clamp(recentlyShownCount, 0, 10) * 10;

  const maximum =
    severity === "CRITICAL" ? 25 : severity === "WARNING" ? 60 : 120;

  return Math.min(raw, maximum);
};

const getDomainScore = (domain) =>
  DOMAIN_PRIORITY[domain] ?? DOMAIN_PRIORITY.OPTIMIZATION;

const getSeverityScore = (severity) => SEVERITY_SCORE[severity] ?? 0;

const getSourceScore = (source) => SOURCE_SCORE[source] ?? 0;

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

const getCandidateActivityDomain = (candidate) => {
  switch (candidate.domain) {
    case "BUDGET":
      return "BUDGET";

    case "BILLS":
    case "RECURRING":
      return "BILLS";

    case "DEBT":
      return "DEBT";

    case "GOALS":
      return "GOALS";

    case "FINANCIAL_RISK":
      return null;

    default:
      return getDomainForAction(candidate.actionType);
  }
};

const getCandidateEntityKey = (candidate) => {
  if (candidate.entityType && candidate.entityId) {
    return `${candidate.entityType}:${candidate.entityId}`;
  }

  const payload = candidate.actionPayload;

  if (payload && typeof payload === "object" && !Array.isArray(payload)) {
    for (const [field, type] of [
      ["categoryId", "CATEGORY"],
      ["debtId", "DEBT"],
      ["goalId", "GOAL"],
      ["merchantId", "MERCHANT"],
      ["billId", "BILL"],
      ["importRowId", "IMPORT_ROW"],
    ]) {
      if (payload[field]) {
        return `${type}:${payload[field]}`;
      }
    }
  }

  if (!candidate.entityId) return null;

  const typeByDomain = {
    BUDGET: "CATEGORY",
    DEBT: "DEBT",
    GOALS: "GOAL",
    RECURRING: "MERCHANT",
    BILLS: "BILL",
  };

  const type = typeByDomain[candidate.domain];

  return type ? `${type}:${candidate.entityId}` : null;
};

// The raw byAction count includes dismissals.
// Only byPositiveAction is suitable for a positive bonus.
const getPersonalizationScore = (candidate, activitySummary) => {
  if (!activitySummary || typeof activitySummary !== "object") {
    return {
      total: 0,
      domainScore: 0,
      actionScore: 0,
      entityScore: 0,
      domain: null,
      entityKey: null,
    };
  }

  const domain = getCandidateActivityDomain(candidate);
  const entityKey = getCandidateEntityKey(candidate);

  const domainRelevance =
    activitySummary.personalization?.domainRelevance ?? {};

  const entityRelevance =
    activitySummary.personalization?.entityRelevance ?? {};

  const positiveActions = activitySummary.counts?.byPositiveAction ?? {};

  const domainScore = clamp(
    domain ? numberOr(domainRelevance[domain]) : 0,
    0,
    PERSONALIZATION_LIMITS.DOMAIN,
  );

  const actionScore = clamp(
    candidate.actionType
      ? numberOr(positiveActions[candidate.actionType]) * 0.75
      : 0,
    0,
    PERSONALIZATION_LIMITS.ACTION,
  );

  const entityScore = clamp(
    entityKey ? numberOr(entityRelevance[entityKey]) : 0,
    0,
    PERSONALIZATION_LIMITS.ENTITY,
  );

  const total = clamp(
    domainScore + actionScore + entityScore,
    0,
    PERSONALIZATION_LIMITS.TOTAL,
  );

  return {
    total: Number(total.toFixed(2)),
    domainScore: Number(domainScore.toFixed(2)),
    actionScore: Number(actionScore.toFixed(2)),
    entityScore: Number(entityScore.toFixed(2)),
    domain,
    entityKey,
  };
};

const calculatePriorityBreakdown = (
  candidate,
  { activitySummary = null } = {},
) => {
  const evidenceSources = normalizeEvidenceSources(candidate);
  const personalization = getPersonalizationScore(candidate, activitySummary);

  const repetition = getRepetitionSignals(candidate);

  const domainScore = getDomainScore(candidate.domain);
  const severityScore = getSeverityScore(candidate.severity);
  const sourceScore = getSourceScore(candidate.source);
  const urgencyScore = getUrgencyScore(candidate.urgency);

  const impactScore = getFinancialImpactScore(
    candidate.financialImpactPercentage,
  );

  const confidenceScore = getConfidenceScore(candidate.confidence);

  const correlationScore = getCorrelationScore(evidenceSources);

  const repetitionPenalty = getRepetitionPenalty(
    repetition,
    candidate.severity,
  );

  const total = Math.round(
    domainScore +
      severityScore +
      sourceScore +
      urgencyScore +
      impactScore +
      confidenceScore +
      correlationScore +
      personalization.total -
      repetitionPenalty,
  );

  return {
    domainScore,
    severityScore,
    sourceScore,
    urgencyScore,
    impactScore,
    confidenceScore,
    correlationScore,
    personalizationScore: personalization.total,
    personalization,
    repetitionPenalty,
    repetition,
    evidenceSources,
    financialEvidenceSources: getFinancialEvidenceSources(evidenceSources),
    evidenceFamilies: getEvidenceFamilies(evidenceSources),
    total,
  };
};

const calculatePriorityScore = (candidate, options = {}) =>
  calculatePriorityBreakdown(candidate, options).total;

const getCandidateGroupKey = (candidate) => {
  if (candidate.groupKey) return candidate.groupKey;

  if (candidate.entityId) {
    return `${candidate.domain ?? "GENERAL"}:${candidate.entityId}`;
  }

  if (candidate.code) {
    return `${candidate.domain ?? "GENERAL"}:${candidate.code}`;
  }

  if (candidate.dedupeKey) return candidate.dedupeKey;

  return `${candidate.domain ?? "GENERAL"}:${candidate.title ?? "SUGGESTION"}`;
};

const prepareCandidate = (candidate, activitySummary = null) => {
  const prepared = {
    ...candidate,
    groupKey: getCandidateGroupKey(candidate),
    evidenceSources: normalizeEvidenceSources(candidate),
    relatedCodes: unique([candidate.code, ...(candidate.relatedCodes ?? [])]),
  };

  const breakdown = calculatePriorityBreakdown(prepared, { activitySummary });

  return {
    ...prepared,
    priorityScore: breakdown.total,
    priorityBreakdown: breakdown,
    personalization: breakdown.personalization,
  };
};

const mergeCandidateGroup = (candidates, activitySummary = null) => {
  const sorted = [...candidates].sort(
    (a, b) => b.priorityScore - a.priorityScore,
  );

  const primary = sorted[0];

  if (sorted.length === 1) return primary;

  const evidenceSources = unique(
    sorted.flatMap((candidate) => candidate.evidenceSources ?? []),
  );

  const relatedCodes = unique(
    sorted.flatMap((candidate) => candidate.relatedCodes ?? []),
  );

  const evidence = sorted.flatMap((candidate) =>
    candidate.evidence == null ? [] : [candidate.evidence],
  );

  const dismissalCount = Math.max(
    ...sorted.map(
      (candidate) => getRepetitionSignals(candidate).dismissalCount,
    ),
  );

  const recentlyShownCount = Math.max(
    ...sorted.map(
      (candidate) => getRepetitionSignals(candidate).recentlyShownCount,
    ),
  );

  const merged = {
    ...primary,

    source:
      getEvidenceFamilies(evidenceSources).length > 1
        ? "COMBINED"
        : primary.source,

    evidenceSources,
    relatedCodes,

    evidence: evidence.length === 1 ? evidence[0] : evidence,

    dismissalCount,
    recentlyShownCount,
  };

  const breakdown = calculatePriorityBreakdown(merged, { activitySummary });

  return {
    ...merged,
    priorityScore: breakdown.total,
    priorityBreakdown: breakdown,
    personalization: breakdown.personalization,
  };
};

const collapseCandidates = (candidates, activitySummary = null) => {
  const groups = new Map();

  for (const candidate of candidates) {
    const prepared = prepareCandidate(candidate, activitySummary);

    if (!groups.has(prepared.groupKey)) {
      groups.set(prepared.groupKey, []);
    }

    groups.get(prepared.groupKey).push(prepared);
  }

  return [...groups.values()].map((group) =>
    mergeCandidateGroup(group, activitySummary),
  );
};

const sortCandidates = (candidates) =>
  [...candidates].sort((a, b) => {
    const scoreDifference = b.priorityScore - a.priorityScore;

    if (scoreDifference !== 0) return scoreDifference;

    const severityDifference =
      getSeverityScore(b.severity) - getSeverityScore(a.severity);

    if (severityDifference !== 0) return severityDifference;

    const urgencyDifference =
      getUrgencyScore(b.urgency) - getUrgencyScore(a.urgency);

    if (urgencyDifference !== 0) return urgencyDifference;

    const impactDifference =
      getFinancialImpactScore(b.financialImpactPercentage) -
      getFinancialImpactScore(a.financialImpactPercentage);

    if (impactDifference !== 0) return impactDifference;

    const confidenceDifference =
      numberOr(b.confidence) - numberOr(a.confidence);

    if (confidenceDifference !== 0) {
      return confidenceDifference;
    }

    const personalizationDifference =
      numberOr(b.personalization?.total) - numberOr(a.personalization?.total);

    if (personalizationDifference !== 0) {
      return personalizationDifference;
    }

    return String(a.title ?? "").localeCompare(String(b.title ?? ""));
  });

const rankSuggestionCandidates = (
  candidates,
  { limit = 8, includePositive = false, activitySummary = null } = {},
) => {
  if (!Array.isArray(candidates)) {
    return {
      totalCandidates: 0,
      eligibleCandidates: 0,
      collapsedCandidates: 0,
      selectedCount: 0,
      personalizationApplied: Boolean(activitySummary),
      suggestions: [],
    };
  }

  const eligible = candidates.filter(
    (candidate) =>
      candidate &&
      candidate.actionable !== false &&
      (includePositive || candidate.severity !== "POSITIVE"),
  );

  const ranked = sortCandidates(collapseCandidates(eligible, activitySummary));

  const selected = ranked.slice(0, Math.trunc(clamp(limit, 1, 50)));

  return {
    totalCandidates: candidates.length,
    eligibleCandidates: eligible.length,
    collapsedCandidates: ranked.length,
    selectedCount: selected.length,
    personalizationApplied: Boolean(activitySummary),

    suggestions: selected.map((candidate, index) => ({
      ...candidate,
      rank: index + 1,
    })),
  };
};

const suggestionPriorityService = {
  calculatePriorityScore,
  calculatePriorityBreakdown,
  getPersonalizationScore,
  getRepetitionPenalty,
  rankSuggestionCandidates,
};

export {
  calculatePriorityScore,
  calculatePriorityBreakdown,
  getPersonalizationScore,
  getRepetitionPenalty,
  rankSuggestionCandidates,
};

export default suggestionPriorityService;
