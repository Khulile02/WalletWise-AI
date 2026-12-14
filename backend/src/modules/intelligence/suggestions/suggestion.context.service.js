import transactionService from "../../finance/transactions/transaction.service.js";
import financialPlanService from "../../../services/planning/financialPlan.service.js";
import insightService from "../insights/insight.service.js";
import forecastService from "../forecasts/forecast.service.js";
import { createPythonSuggestionsClient } from "./pythonSuggestionsClient.js";

// WALLETWISE SUGGESTION CONTEXT
// Loads trusted evidence; does not create or rank suggestions.
// Finance Plan is loaded once and shared with Insights and Forecasts.

let pythonSuggestionsClient = null;

const getPythonClient = () => {
  if (!pythonSuggestionsClient) {
    pythonSuggestionsClient = createPythonSuggestionsClient();
  }

  return pythonSuggestionsClient;
};

const createError = (message, statusCode = 400) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
};

const getSouthAfricanDateOnly = (date = new Date()) => {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Africa/Johannesburg",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);

  const read = (type) => parts.find((part) => part.type === type)?.value;

  return `${read("year")}-${read("month")}-${read("day")}`;
};

const parseReferenceDate = (value) => {
  const raw =
    value == null || value === ""
      ? getSouthAfricanDateOnly()
      : String(value).trim();

  // Date-only input represents a financial calendar day.
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    const date = new Date(`${raw}T12:00:00.000Z`);

    if (
      Number.isNaN(date.getTime()) ||
      date.toISOString().slice(0, 10) !== raw
    ) {
      throw createError("Invalid suggestion reference date.", 422);
    }

    return date;
  }

  const instant = new Date(raw);

  if (Number.isNaN(instant.getTime())) {
    throw createError("Invalid suggestion reference date.", 422);
  }

  // Timestamps become calendar days in Africa/Johannesburg.
  return new Date(`${getSouthAfricanDateOnly(instant)}T12:00:00.000Z`);
};

const toDateOnly = (value) => {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    throw createError("Invalid transaction date.", 422);
  }

  return date.toISOString().slice(0, 10);
};

const getPeriod = (referenceDate) => ({
  year: referenceDate.getUTCFullYear(),
  month: referenceDate.getUTCMonth() + 1,
  referenceDate: toDateOnly(referenceDate),
});

// Python receives only canonical, posted outflows.
// The transaction ID allows it to return verifiable evidence.
const buildPythonTransactions = (transactions) => {
  if (!Array.isArray(transactions)) return [];

  return transactions
    .filter(
      (transaction) =>
        transaction?.status === "POSTED" &&
        transaction?.direction === "OUTFLOW",
    )
    .map((transaction) => {
      const merchant =
        transaction.merchant?.name ??
        transaction.merchantName ??
        transaction.description ??
        null;

      if (!merchant || !transaction.id) return null;

      const amount = Number(transaction.amount);

      if (!Number.isFinite(amount) || amount <= 0) {
        return null;
      }

      if (!transaction.bookedAt) return null;

      const merchantName = String(merchant).trim();

      if (!merchantName) return null;

      return {
        id: String(transaction.id),
        merchant: merchantName,
        amount,
        date: toDateOnly(transaction.bookedAt),
      };
    })
    .filter(Boolean);
};

const normalizePythonResponse = (response) => {
  const suggestions = Array.isArray(response?.data?.suggestions)
    ? response.data.suggestions
    : Array.isArray(response?.suggestions)
      ? response.suggestions
      : [];

  return {
    success: response?.success !== false,
    count: suggestions.length,
    suggestions,
    raw: response,
  };
};

// Python is advisory. Its failure does not invalidate
// trusted Financial Plan, Insights or Forecasts.
const getPythonContext = async ({ transactions, referenceDate }) => {
  const pythonTransactions = buildPythonTransactions(transactions);

  if (pythonTransactions.length === 0) {
    return {
      available: true,
      used: false,
      count: 0,
      suggestions: [],
      transactionCount: 0,
      reason:
        "No eligible posted outflow transactions were available for pattern detection.",
    };
  }

  try {
    const pythonClient = getPythonClient();

    const response = await pythonClient({
      transactions: pythonTransactions,
      referenceDate: toDateOnly(referenceDate),
    });

    const normalized = normalizePythonResponse(response);

    return {
      available: true,
      used: true,
      transactionCount: pythonTransactions.length,
      count: normalized.count,
      suggestions: normalized.suggestions,
      response: normalized.raw,
    };
  } catch (error) {
    console.error("Ongoing Suggestion Python context failed:", error);

    return {
      available: false,
      used: true,
      transactionCount: pythonTransactions.length,
      count: 0,
      suggestions: [],
      error: "Python suggestion engine is temporarily unavailable.",
    };
  }
};

const buildOngoingSuggestionContext = async (
  workspaceId,
  { referenceDate = null, transactionLookbackMonths = 12 } = {},
) => {
  if (!workspaceId) {
    throw createError("Workspace context is required.", 401);
  }

  const asOf = parseReferenceDate(referenceDate);
  const period = getPeriod(asOf);

  // Financial Plan is calculated exactly once
  // for this recommendation refresh.
  const planningPromise = financialPlanService.getMonthlyFinancialPlan(
    workspaceId,
    period.year,
    period.month,
  );

  // Transaction history starts loading independently.
  const historyPromise = transactionService.getSuggestionTransactionHistory(
    workspaceId,
    {
      referenceDate: period.referenceDate,
      lookbackMonths: transactionLookbackMonths,
    },
  );

  // Insights receives the same Financial Plan.
  // It must not calculate a second copy.
  const insightsPromise = planningPromise.then((financialPlan) =>
    insightService.getMonthlyInsights(workspaceId, period.year, period.month, {
      financialPlan,
    }),
  );

  // Forecast also receives the same Financial Plan,
  // but continues loading external economic factors itself.
  const forecastPromise = planningPromise.then((financialPlan) =>
    forecastService.getMonthlyForecast(
      workspaceId,
      period.year,
      period.month,
      asOf,
      { financialPlan },
    ),
  );

  // Any failure in an essential financial engine stops
  // the refresh rather than expiring valid suggestions
  // on the basis of incomplete evidence.
  const [planning, insights, forecast, transactionHistory] = await Promise.all([
    planningPromise,
    insightsPromise,
    forecastPromise,
    historyPromise,
  ]);

  // Python only runs after canonical transaction
  // history has been loaded.
  const python = await getPythonContext({
    transactions: transactionHistory?.transactions ?? [],
    referenceDate: asOf,
  });

  return {
    generatedAt: new Date(),

    period: {
      year: period.year,
      month: period.month,
      referenceDate: period.referenceDate,
    },

    planning,
    insights,
    forecast,

    transactions: {
      from: transactionHistory?.from ?? null,
      to: transactionHistory?.to ?? period.referenceDate,
      lookbackMonths:
        transactionHistory?.lookbackMonths ?? transactionLookbackMonths,
      count:
        transactionHistory?.count ??
        transactionHistory?.transactions?.length ??
        0,
      items: transactionHistory?.transactions ?? [],
    },

    python,
  };
};

const summarizeOngoingSuggestionContext = (context) => ({
  period: context.period,
  financialStatus: context.planning?.status ?? null,
  forecastStatus: context.forecast?.forecastStatus ?? null,
  forecastConfidence: context.forecast?.confidence ?? null,
  insightCount: context.insights?.insightCount ?? 0,
  criticalInsights: context.insights?.counts?.critical ?? 0,
  warningInsights: context.insights?.counts?.warning ?? 0,
  transactionCount: context.transactions?.count ?? 0,
  pythonAvailable: context.python?.available ?? false,
  pythonUsed: context.python?.used ?? false,
  pythonTransactionCount: context.python?.transactionCount ?? 0,
  pythonSuggestionCount: context.python?.count ?? 0,
});

const suggestionContextService = {
  buildOngoingSuggestionContext,
  summarizeOngoingSuggestionContext,
};

export { buildOngoingSuggestionContext, summarizeOngoingSuggestionContext };

export default suggestionContextService;
