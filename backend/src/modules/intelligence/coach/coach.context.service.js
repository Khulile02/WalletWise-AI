import financialPlanService from "../../../services/planning/financialPlan.service.js";

import analyticsService from "../../finance/analytics/analytics.service.js";

import budgetService from "../../finance/budgets/budget.service.js";

import billService from "../../finance/bills/bill.service.js";

import goalService from "../../finance/goals/goal.service.js";

import debtService from "../../finance/debts/debt.service.js";

import balanceService from "../../finance/balances/balance.service.js";

import insightService from "../insights/insight.service.js";

import forecastService from "../forecasts/forecast.service.js";

import externalFactorService from "../externalFactors/externalFactor.service.js";

import scenarioService from "../scenarios/scenario.service.js";

import coachContextRepository from "./coach.context.repository.js";

import {
  enrichQueryPlanWithEntities,
  normalizeText,
} from "./coach.queryPlanner.js";

// SAFE CALL

const safeCall = async (callback) => {
  try {
    const data = await callback();

    return {
      ok: true,
      data,
      error: null,
    };
  } catch (error) {
    return {
      ok: false,
      data: null,

      error: {
        statusCode: error?.statusCode ?? 500,

        message: error?.message ?? "Unavailable",
      },
    };
  }
};

// REMOVE INTERNAL IDS

const removeInternalIds = (value) => {
  if (value === null || value === undefined) {
    return value;
  }

  if (Array.isArray(value)) {
    return value.map(removeInternalIds);
  }

  if (typeof value !== "object") {
    return value;
  }

  const result = {};

  for (const [key, nestedValue] of Object.entries(value)) {
    const normalizedKey = key.toLowerCase();

    if (
      normalizedKey === "id" ||
      normalizedKey.endsWith("id") ||
      normalizedKey.endsWith("ids")
    ) {
      continue;
    }

    result[key] = removeInternalIds(nestedValue);
  }

  return result;
};

// MONTH QUERY

const buildMonthQuery = (year, month) => {
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();

  return {
    from: `${year}-${String(month).padStart(2, "0")}-01`,

    to: `${year}-${String(month).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`,
  };
};

// MONTH DATE RANGE

const buildMonthDateRange = (year, month) => {
  return {
    startDate: new Date(Date.UTC(year, month - 1, 1)),

    endDate: new Date(Date.UTC(year, month, 1)),
  };
};

// MATCH NAMES

const matchNames = (message, names) => {
  const normalizedMessage = ` ${normalizeText(message)} `;

  const candidates = [...new Set((names ?? []).filter(Boolean))]
    .map((name) => ({
      name,

      normalized: normalizeText(name),
    }))
    .filter((item) => item.normalized.length >= 2)
    .sort((a, b) => b.normalized.length - a.normalized.length);

  const matched = [];

  for (const candidate of candidates) {
    const needle = ` ${candidate.normalized} `;

    if (!normalizedMessage.includes(needle)) {
      continue;
    }

    const alreadyCovered = matched.some((existing) =>
      normalizeText(existing).includes(candidate.normalized),
    );

    if (alreadyCovered) {
      continue;
    }

    matched.push(candidate.name);
  }

  return matched;
};

// RESOLVE ENTITIES

const resolveFocusEntities = (message, referenceData) => {
  return {
    categories: matchNames(message, referenceData?.categories),

    merchants: matchNames(message, referenceData?.merchants),

    bills: matchNames(message, referenceData?.bills),

    goals: matchNames(message, referenceData?.goals),

    debts: matchNames(message, referenceData?.debts),

    accounts: matchNames(message, referenceData?.accounts),
  };
};

// HISTORICAL SUMMARY

const getMonthlyExtremes = (monthlyData) => {
  if (!Array.isArray(monthlyData) || monthlyData.length === 0) {
    return {
      monthCount: 0,
      months: [],
      lowestSpendingMonth: null,
      highestSpendingMonth: null,
      highestNetCashFlowMonth: null,
      lowestNetCashFlowMonth: null,
    };
  }

  const months = monthlyData.map((item) => ({
    month: item.month,

    income: item.income,

    spending: item.spending,

    netCashFlow: item.netCashFlow,

    transactionCount: item.transactionCount,
  }));

  const spendingOrder = [...months].sort(
    (a, b) => Number(a.spending) - Number(b.spending),
  );

  const cashFlowOrder = [...months].sort(
    (a, b) => Number(b.netCashFlow) - Number(a.netCashFlow),
  );

  return {
    monthCount: months.length,

    months: months.slice(-24),

    lowestSpendingMonth: spendingOrder[0],

    highestSpendingMonth: spendingOrder[spendingOrder.length - 1],

    highestNetCashFlowMonth: cashFlowOrder[0],

    lowestNetCashFlowMonth: cashFlowOrder[cashFlowOrder.length - 1],
  };
};

// FILTER BY NAME

const filterByNames = (items, names, selector) => {
  if (!Array.isArray(items)) {
    return [];
  }

  if (!Array.isArray(names) || names.length === 0) {
    return items;
  }

  const wanted = new Set(names.map((name) => normalizeText(name)));

  return items.filter((item) => wanted.has(normalizeText(selector(item))));
};

// TRANSACTION FOCUS

const transactionMatchesFocus = (transaction, focusEntities) => {
  const merchantName =
    transaction.merchant?.name ?? transaction.merchantName ?? "";

  const categoryName = transaction.category?.name ?? "";

  const accountName = transaction.account?.name ?? "";

  const merchantMatch = focusEntities.merchants.some(
    (name) => normalizeText(name) === normalizeText(merchantName),
  );

  const categoryMatch = focusEntities.categories.some(
    (name) => normalizeText(name) === normalizeText(categoryName),
  );

  const accountMatch = focusEntities.accounts.some(
    (name) => normalizeText(name) === normalizeText(accountName),
  );

  if (
    focusEntities.merchants.length === 0 &&
    focusEntities.categories.length === 0 &&
    focusEntities.accounts.length === 0
  ) {
    return true;
  }

  return merchantMatch || categoryMatch || accountMatch;
};

// INSIGHTS

const compactInsights = (insights, detailed) => {
  if (!insights) {
    return null;
  }

  const limit = detailed ? 15 : 8;

  return {
    financialStatus: insights.financialStatus ?? null,

    metrics: removeInternalIds(insights.metrics ?? {}),

    counts: removeInternalIds(insights.counts ?? {}),

    important: removeInternalIds(
      (insights.insights ?? []).slice(0, limit).map((item) => ({
        code: item.code,

        type: item.type,

        severity: item.severity,

        title: item.title,

        message: item.message,

        value: item.value,

        percentage: item.percentage,

        category: item.category,

        action: item.action,
      })),
    ),
  };
};

// FORECAST CATEGORY
//
// Rename Coach-facing MONEY fields so the Numeric Guard
// can identify them correctly.
//
// We do NOT change Forecast Service itself.

const compactForecastCategory = (category) => {
  return {
    category: category.category,

    budgetAmount: category.budget,

    spentSoFarAmount: category.spentSoFar,

    baseProjectedAmount: category.baseProjected,

    baseUsagePercentage: category.baseUsagePercentage,

    baseRisk: category.baseRisk,

    externalAdjustment: removeInternalIds(category.externalAdjustment),

    adjustedProjectedAmount: category.adjustedProjected,

    adjustedUsagePercentage: category.adjustedUsagePercentage,

    adjustedRisk: category.adjustedRisk,

    projectedOverspendAmount: category.projectedOverspend,

    projectedRemainingAmount: category.projectedRemaining,
  };
};

// FORECAST

const compactForecast = (forecast, queryPlan, focusEntities) => {
  if (!forecast) {
    return null;
  }

  let categories = forecast?.categoryForecast?.categories ?? [];

  if (focusEntities.categories.length > 0) {
    categories = filterByNames(
      categories,
      focusEntities.categories,
      (item) => item.category,
    );
  } else {
    categories = categories.filter(
      (item) =>
        item.adjustedRisk === "OVER_BUDGET" ||
        item.adjustedRisk === "HIGH" ||
        item.adjustedRisk === "MEDIUM",
    );
  }

  const categoryRisks = categories
    .slice(0, queryPlan.detailedResponse ? 10 : 6)
    .map(compactForecastCategory);

  let goalForecasts = forecast.goalForecasts ?? [];

  if (focusEntities.goals.length > 0) {
    goalForecasts = filterByNames(
      goalForecasts,
      focusEntities.goals,
      (item) => item.name,
    );
  }

  let debtForecasts = forecast.debtForecasts ?? [];

  if (focusEntities.debts.length > 0) {
    debtForecasts = filterByNames(
      debtForecasts,
      focusEntities.debts,
      (item) => item.name,
    );
  }

  return {
    status: forecast.forecastStatus ?? null,

    confidence: forecast.confidence ?? null,

    projectionBasis: forecast.projectionBasis ?? null,

    period: removeInternalIds(forecast.period ?? null),

    externalFactorsApplied: forecast.externalFactorsApplied ?? false,

    summary: removeInternalIds(forecast.summary ?? {}),

    adjustedForecast: removeInternalIds(forecast.adjustedForecast ?? null),

    baseForecast: queryPlan.detailedResponse
      ? removeInternalIds(forecast.baseForecast ?? null)
      : null,

    categoryRisks,

    goalForecasts: removeInternalIds(goalForecasts.slice(0, 5)),

    debtForecasts: removeInternalIds(debtForecasts.slice(0, 5)),
  };
};

// SCENARIO CHANGE DETECTION

const hasScenarioChange = (scenarioRequest, names) => {
  const changes = scenarioRequest?.changes;

  if (!changes || typeof changes !== "object") {
    return false;
  }

  return names.some((name) => {
    const value = changes[name];

    if (Array.isArray(value)) {
      return value.length > 0;
    }

    return value !== null && value !== undefined;
  });
};

// BUILD CONTEXT

const buildContext = async ({
  workspaceId,
  message,
  queryPlan,
  scenarioRequest = null,
}) => {
  // ====================================================
  // ENTITY LOOKUP
  // ====================================================

  const referenceResult = await safeCall(() =>
    coachContextRepository.findEntityNames(workspaceId),
  );

  const referenceData = referenceResult.data ?? {
    categories: [],
    merchants: [],
    bills: [],
    goals: [],
    debts: [],
    accounts: [],
  };

  const focusEntities = resolveFocusEntities(message, referenceData);

  const resolvedPlan = enrichQueryPlanWithEntities(queryPlan, focusEntities);

  const topics = resolvedPlan.topics;

  const { year, month } = resolvedPlan.targetPeriod;

  const detailed = resolvedPlan.detailedResponse;

  const overview = topics.includes("OVERVIEW") || topics.includes("GENERAL");

  const scenarioTouchesBudget = hasScenarioChange(scenarioRequest, [
    "budget",
    "budgets",
    "categories",
    "spending",
  ]);

  const scenarioTouchesGoals = hasScenarioChange(scenarioRequest, [
    "goal",
    "goals",
  ]);

  const scenarioTouchesDebts = hasScenarioChange(scenarioRequest, [
    "debt",
    "debts",
  ]);

  const scenarioTouchesBills = hasScenarioChange(scenarioRequest, [
    "bill",
    "bills",
  ]);

  // ====================================================
  // WHAT DO WE ACTUALLY NEED?
  // ====================================================

  const needsPlan =
    overview ||
    detailed ||
    Boolean(scenarioRequest) ||
    topics.some((topic) =>
      [
        "BUDGET",
        "BILLS",
        "GOALS",
        "DEBT",
        "INSIGHTS",
        "FORECAST",
        "EXTERNAL_FACTORS",
        "SCENARIO",
      ].includes(topic),
    );

  const needsSummary =
    overview ||
    detailed ||
    resolvedPlan.calculations.length > 0 ||
    topics.some((topic) =>
      [
        "SPENDING",
        "INCOME",
        "CATEGORY",
        "MERCHANT",
        "TRANSACTIONS",
        "HISTORICAL",
      ].includes(topic),
    );

  const needsHistory =
    topics.includes("HISTORICAL") ||
    resolvedPlan.requestedPeriods.length > 1 ||
    resolvedPlan.calculations.some((item) =>
      ["DIFFERENCE", "AVERAGE"].includes(item),
    );

  const needsCategories =
    overview ||
    detailed ||
    topics.includes("CATEGORY") ||
    topics.includes("BUDGET") ||
    focusEntities.categories.length > 0;

  const needsMerchants =
    detailed ||
    topics.includes("MERCHANT") ||
    focusEntities.merchants.length > 0;

  const needsTransactions = topics.includes("TRANSACTIONS");

  const needsInsights =
    overview ||
    detailed ||
    topics.includes("INSIGHTS") ||
    topics.includes("FORECAST");

  const needsForecast =
    overview ||
    detailed ||
    Boolean(scenarioRequest) ||
    topics.some((topic) =>
      ["FORECAST", "EXTERNAL_FACTORS", "GOALS", "DEBT", "SCENARIO"].includes(
        topic,
      ),
    );

  const needsExternalFactors =
    detailed ||
    topics.includes("EXTERNAL_FACTORS") ||
    topics.includes("FORECAST");

  const needsBalance = overview || detailed || topics.includes("BALANCE");

  const needsAccounts = detailed || topics.includes("ACCOUNTS");

  // ====================================================
  // WHAT SHOULD BE SENT TO THE LLM?
  // ====================================================

  const includeBudgetContext =
    overview ||
    detailed ||
    topics.includes("BUDGET") ||
    topics.includes("CATEGORY") ||
    focusEntities.categories.length > 0 ||
    scenarioTouchesBudget;

  const includeGoalsContext =
    overview || detailed || topics.includes("GOALS") || scenarioTouchesGoals;

  const includeDebtsContext =
    overview || detailed || topics.includes("DEBT") || scenarioTouchesDebts;

  const includeBillsContext =
    overview || detailed || topics.includes("BILLS") || scenarioTouchesBills;

  const includeFullPlanContext =
    overview ||
    detailed ||
    topics.includes("BUDGET") ||
    topics.includes("INSIGHTS") ||
    topics.includes("FORECAST") ||
    topics.includes("EXTERNAL_FACTORS") ||
    topics.includes("SCENARIO") ||
    Boolean(scenarioRequest);

  const monthQuery = buildMonthQuery(year, month);

  const monthRange = buildMonthDateRange(year, month);

  // ====================================================
  // PRIMARY DATA
  // ====================================================

  const [
    planResult,
    summaryResult,
    historyResult,
    categoryResult,
    merchantResult,
    insightsResult,
    forecastResult,
    externalFactorsResult,
    balanceResult,
    transactionsResult,
    accountsResult,
    scenarioResult,
  ] = await Promise.all([
    needsPlan
      ? safeCall(() =>
          financialPlanService.getMonthlyFinancialPlan(
            workspaceId,
            year,
            month,
          ),
        )
      : Promise.resolve({
          ok: false,
          data: null,
        }),

    needsSummary
      ? safeCall(() => analyticsService.getSummary(workspaceId, monthQuery))
      : Promise.resolve({
          ok: false,
          data: null,
        }),

    needsHistory
      ? safeCall(() => analyticsService.getMonthlyTrend(workspaceId, {}))
      : Promise.resolve({
          ok: false,
          data: null,
        }),

    needsCategories
      ? safeCall(() =>
          analyticsService.getCategoryBreakdown(workspaceId, monthQuery),
        )
      : Promise.resolve({
          ok: false,
          data: null,
        }),

    needsMerchants
      ? safeCall(() =>
          analyticsService.getMerchantBreakdown(workspaceId, monthQuery),
        )
      : Promise.resolve({
          ok: false,
          data: null,
        }),

    needsInsights
      ? safeCall(() =>
          insightService.getMonthlyInsights(workspaceId, year, month),
        )
      : Promise.resolve({
          ok: false,
          data: null,
        }),

    needsForecast
      ? safeCall(() =>
          forecastService.getMonthlyForecast(workspaceId, year, month),
        )
      : Promise.resolve({
          ok: false,
          data: null,
        }),

    needsExternalFactors
      ? safeCall(() =>
          externalFactorService.getMonthlyFactors(workspaceId, year, month),
        )
      : Promise.resolve({
          ok: false,
          data: null,
        }),

    needsBalance
      ? safeCall(() => balanceService.getRemaining(workspaceId))
      : Promise.resolve({
          ok: false,
          data: null,
        }),

    needsTransactions
      ? safeCall(() =>
          coachContextRepository.findTransactions(workspaceId, {
            ...monthRange,
            limit: 50,
          }),
        )
      : Promise.resolve({
          ok: false,
          data: null,
        }),

    needsAccounts
      ? safeCall(() => coachContextRepository.findAccounts(workspaceId))
      : Promise.resolve({
          ok: false,
          data: null,
        }),

    scenarioRequest
      ? safeCall(() =>
          scenarioService.runMonthlyScenario(workspaceId, {
            year,
            month,

            name: scenarioRequest.name ?? "Coach Scenario",

            changes: scenarioRequest.changes,
          }),
        )
      : Promise.resolve({
          ok: false,
          data: null,
        }),
  ]);

  const plan = planResult.data;

  // ====================================================
  // DOMAIN DATA
  // ====================================================

  let budget = includeBudgetContext ? (plan?.budget ?? null) : null;

  let goals = includeGoalsContext ? (plan?.goals ?? null) : null;

  let debts = includeDebtsContext ? (plan?.debts ?? null) : null;

  let bills = includeBillsContext ? (plan?.bills ?? null) : null;

  // ====================================================
  // FALLBACK DOMAIN LOADS
  // ====================================================

  const [budgetFallback, goalFallback, debtFallback, billFallback] =
    await Promise.all([
      includeBudgetContext && !budget
        ? safeCall(() =>
            budgetService.getBudgetByPeriod(workspaceId, year, month),
          )
        : Promise.resolve({
            ok: false,
            data: null,
          }),

      includeGoalsContext && !goals
        ? safeCall(() => goalService.getActiveGoalSummary(workspaceId))
        : Promise.resolve({
            ok: false,
            data: null,
          }),

      includeDebtsContext && !debts
        ? safeCall(() => debtService.getDebtSummary(workspaceId))
        : Promise.resolve({
            ok: false,
            data: null,
          }),

      includeBillsContext && !bills
        ? safeCall(() => billService.getMonthlyBills(workspaceId, year, month))
        : Promise.resolve({
            ok: false,
            data: null,
          }),
    ]);

  budget = budget ?? budgetFallback.data;

  goals = goals ?? goalFallback.data;

  debts = debts ?? debtFallback.data;

  bills = bills ?? billFallback.data;

  // ====================================================
  // CATEGORY ANALYTICS
  // ====================================================

  let categoryItems = categoryResult.data ?? [];

  categoryItems = filterByNames(
    categoryItems,
    focusEntities.categories,
    (item) => item.category,
  );

  categoryItems = categoryItems.slice(0, detailed ? 15 : 8);

  // ====================================================
  // MERCHANT ANALYTICS
  // ====================================================

  let merchantItems = merchantResult.data ?? [];

  merchantItems = filterByNames(
    merchantItems,
    focusEntities.merchants,
    (item) => item.merchant,
  );

  merchantItems = merchantItems.slice(0, detailed ? 15 : 8);

  // ====================================================
  // GOALS
  // ====================================================

  let goalItems = goals?.goals ?? [];

  goalItems = filterByNames(
    goalItems,
    focusEntities.goals,
    (item) => item.name,
  );

  goalItems = goalItems.slice(0, 6);

  // ====================================================
  // DEBTS
  // ====================================================

  let debtItems = debts?.debts ?? [];

  debtItems = filterByNames(
    debtItems,
    focusEntities.debts,
    (item) => item.name,
  );

  debtItems = debtItems.slice(0, 6);

  // ====================================================
  // BILLS
  // ====================================================

  let billItems = bills?.bills ?? [];

  billItems = filterByNames(
    billItems,
    focusEntities.bills,
    (item) => item.name,
  );

  billItems = billItems.slice(0, 8);

  // ====================================================
  // BUDGET ALLOCATIONS
  // ====================================================

  let budgetAllocations = budget?.allocations ?? [];

  if (focusEntities.categories.length > 0) {
    budgetAllocations = filterByNames(
      budgetAllocations,
      focusEntities.categories,
      (item) => item.category,
    );
  }

  budgetAllocations = budgetAllocations.slice(0, detailed ? 15 : 8);

  // ====================================================
  // TRANSACTIONS
  // ====================================================

  const transactions = (transactionsResult.data ?? [])
    .filter((transaction) =>
      transactionMatchesFocus(transaction, focusEntities),
    )
    .slice(0, 20)
    .map((transaction) => ({
      amount: transaction.amount.toString(),

      direction: transaction.direction,

      bookedAt: transaction.bookedAt,

      description: transaction.description,

      merchant: transaction.merchant?.name ?? transaction.merchantName ?? null,

      category: transaction.category?.name ?? null,

      account: transaction.account?.name ?? null,

      currency: transaction.account?.currency ?? "ZAR",
    }));

  // ====================================================
  // ACCOUNTS
  // ====================================================

  const accounts = (accountsResult.data ?? [])
    .filter(
      (account) =>
        focusEntities.accounts.length === 0 ||
        focusEntities.accounts.includes(account.name),
    )
    .slice(0, 10)
    .map((account) => ({
      name: account.name,

      institution: account.institution,

      accountType: account.accountType,

      currency: account.currency,

      latestBalance: account.balanceSnapshots?.[0]
        ? {
            amount: account.balanceSnapshots[0].amount.toString(),

            basis: account.balanceSnapshots[0].basis,

            asOf: account.balanceSnapshots[0].asOf,
          }
        : null,
    }));

  // ====================================================
  // FINANCIAL PLAN
  // ====================================================

  const financialPlanContext = plan
    ? {
        status: plan.status,

        ...(includeFullPlanContext
          ? {
              planned: removeInternalIds(plan.planned ?? {}),

              percentages: removeInternalIds(plan.percentages ?? {}),

              actual: removeInternalIds(plan.actual ?? {}),

              meaning: {
                plannedBuffer: "A planning value, not a bank balance.",

                actualAfterCommitments:
                  "A WalletWise planning position, not confirmed spendable cash.",
              },
            }
          : {}),
      }
    : null;

  // ====================================================
  // CONTEXT
  // ====================================================

  const context = {
    query: {
      targetPeriod: resolvedPlan.targetPeriod,

      requestedPeriods: resolvedPlan.requestedPeriods,

      topics: resolvedPlan.topics,

      calculations: resolvedPlan.calculations,

      detailedResponse: resolvedPlan.detailedResponse,

      comparison: resolvedPlan.comparison,

      focusEntities,
    },

    monthlySummary: summaryResult.data,

    historicalAnalytics: historyResult.ok
      ? getMonthlyExtremes(historyResult.data)
      : null,

    financialPlan: financialPlanContext,

    budget: budget
      ? {
          status: budget.status ?? null,

          categoryBudgetTotal: budget.plannedCategoryTotal ?? null,

          budgetedSpending: budget.budgetedSpending ?? null,

          unbudgetedSpending: budget.unbudgetedSpending ?? null,

          totalActualSpending: budget.actualSpending ?? null,

          remainingCategoryBudget: budget.remainingCategoryBudget ?? null,

          budgetUsagePercentage: budget.percentageUsed ?? null,

          allocations: removeInternalIds(budgetAllocations),

          unbudgetedCategories: removeInternalIds(
            (budget.unbudgetedCategories ?? []).slice(0, 8),
          ),
        }
      : null,

    categoryAnalytics: categoryResult.ok
      ? {
          categories: removeInternalIds(categoryItems),
        }
      : null,

    merchantAnalytics: merchantResult.ok
      ? {
          merchants: removeInternalIds(merchantItems),
        }
      : null,

    transactions: transactions.length > 0 ? transactions : null,

    accounts: accounts.length > 0 ? accounts : null,

    bills: bills
      ? {
          billCount: bills.billCount ?? 0,

          paidBillCount: bills.paidBillCount ?? 0,

          outstandingBillCount: bills.outstandingBillCount ?? 0,

          totalExpectedAmount: bills.totalExpected ?? "0.00",

          paidExpectedAmount: bills.paidExpectedTotal ?? "0.00",

          matchedTransactionAmount: bills.matchedTransactionTotal ?? "0.00",

          outstandingAmount:
            bills.outstandingTotal ?? bills.totalExpected ?? "0.00",

          items: removeInternalIds(
            billItems.map((bill) => ({
              name: bill.name,

              expectedAmount: bill.expectedAmount,

              frequency: bill.frequency,

              dueDate: bill.dueDate,

              autoPay: bill.autoPay,

              paymentStatus: bill.paymentStatus ?? null,

              paid: bill.paid ?? false,

              paidAmount: bill.paidAmount ?? "0.00",

              outstandingAmount: bill.outstandingAmount ?? null,

              matchedTransaction: bill.matchedTransaction
                ? {
                    amount: bill.matchedTransaction.amount,

                    bookedAt: bill.matchedTransaction.bookedAt,

                    description: bill.matchedTransaction.description,

                    merchantName: bill.matchedTransaction.merchantName,
                  }
                : null,
            })),
          ),
        }
      : null,

    goals: goals
      ? {
          activeGoalCount: goals.activeGoalCount ?? 0,

          requiredMonthlyContribution:
            goals.requiredMonthlyContribution ?? "0.00",

          items: removeInternalIds(goalItems),
        }
      : null,

    debts: debts
      ? {
          activeDebtCount: debts.activeDebtCount ?? 0,

          totalCurrentBalance: debts.totalCurrentBalance ?? "0.00",

          totalMinimumPayment: debts.totalMinimumPayment ?? "0.00",

          totalPlannedMonthlyPayment:
            debts.totalPlannedMonthlyPayment ?? "0.00",

          estimatedMonthlyInterest: debts.estimatedMonthlyInterest ?? "0.00",

          paymentVerification:
            "Debt transaction matching is not implemented. Planned debt payments do not prove payment occurred.",

          items: removeInternalIds(debtItems),
        }
      : null,

    insights: compactInsights(insightsResult.data, detailed),

    forecast: compactForecast(forecastResult.data, resolvedPlan, focusEntities),

    externalFactors: externalFactorsResult.data
      ? removeInternalIds({
          period: externalFactorsResult.data.period,

          factorCount: externalFactorsResult.data.factorCount,

          factors: externalFactorsResult.data.factors,

          adjustments: externalFactorsResult.data.adjustments,

          hasExternalFactors: externalFactorsResult.data.hasExternalFactors,
        })
      : null,

    remainingBalance: balanceResult.data
      ? {
          label: "Latest known WalletWise balance",

          amount: balanceResult.data.amount ?? null,

          currency: balanceResult.data.currency ?? "ZAR",

          basis: balanceResult.data.basis ?? null,

          hasBalanceData: balanceResult.data.hasBalanceData ?? false,

          isComplete: balanceResult.data.isComplete ?? false,

          accountsMissingBalance:
            balanceResult.data.accountsMissingBalance ?? 0,

          asOf: balanceResult.data.asOf ?? null,
        }
      : null,

    scenario: scenarioResult.data
      ? {
          name: scenarioResult.data.name,

          persisted: scenarioResult.data.persisted,

          impact: scenarioResult.data.impact,

          meaning:
            "Scenario values are hypothetical planning results for the selected period. WORSE means a smaller planning buffer or greater shortfall, not automatically a bad decision.",

          baseline: removeInternalIds(scenarioResult.data.baseline),

          result: removeInternalIds(scenarioResult.data.scenario),

          difference: removeInternalIds(scenarioResult.data.difference),
        }
      : null,

    availability: {
      financialPlan: planResult.ok,

      monthlySummary: summaryResult.ok,

      historicalAnalytics: historyResult.ok,

      categoryAnalytics: categoryResult.ok,

      merchantAnalytics: merchantResult.ok,

      insights: insightsResult.ok,

      forecast: forecastResult.ok,

      externalFactors: externalFactorsResult.ok,

      remainingBalance: balanceResult.ok,

      transactions: transactionsResult.ok,

      accounts: accountsResult.ok,

      budget: Boolean(budget),

      goals: Boolean(goals),

      debts: Boolean(debts),

      bills: Boolean(bills),

      scenario: scenarioResult.ok,
    },
  };

  return {
    queryPlan: resolvedPlan,

    context,
  };
};

// REDUCED CONTEXT RETRY

const buildMinimalContext = (context) => {
  return {
    query: context.query,

    calculations: context.calculations ?? [],

    monthlySummary: context.monthlySummary,

    historicalAnalytics: context.historicalAnalytics,

    financialPlan: context.financialPlan
      ? {
          status: context.financialPlan.status,

          planned: context.financialPlan.planned,

          percentages: context.financialPlan.percentages,

          actual: context.financialPlan.actual,
        }
      : null,

    budget: context.budget
      ? {
          categoryBudgetTotal: context.budget.categoryBudgetTotal,

          budgetedSpending: context.budget.budgetedSpending,

          unbudgetedSpending: context.budget.unbudgetedSpending,

          totalActualSpending: context.budget.totalActualSpending,

          budgetUsagePercentage: context.budget.budgetUsagePercentage,

          allocations: (context.budget.allocations ?? []).slice(0, 6),
        }
      : null,

    categoryAnalytics: context.categoryAnalytics,

    merchantAnalytics: context.merchantAnalytics,

    bills: context.bills,

    goals: context.goals,

    debts: context.debts,

    insights: context.insights
      ? {
          financialStatus: context.insights.financialStatus,

          metrics: context.insights.metrics,

          important: (context.insights.important ?? []).slice(0, 5),
        }
      : null,

    forecast: context.forecast
      ? {
          status: context.forecast.status,

          confidence: context.forecast.confidence,

          period: context.forecast.period,

          summary: context.forecast.summary,

          adjustedForecast: context.forecast.adjustedForecast,

          categoryRisks: (context.forecast.categoryRisks ?? []).slice(0, 4),

          goalForecasts: (context.forecast.goalForecasts ?? []).slice(0, 3),

          debtForecasts: (context.forecast.debtForecasts ?? []).slice(0, 3),
        }
      : null,

    externalFactors: context.externalFactors,

    remainingBalance: context.remainingBalance,

    scenario: context.scenario,

    availability: context.availability,
  };
};

// EXPORT

const coachContextService = {
  buildContext,
  buildMinimalContext,
};

export default coachContextService;
