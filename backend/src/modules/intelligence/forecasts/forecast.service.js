import financialPlanService from "../../../services/planning/financialPlan.service.js";
import externalFactorService from "../externalFactors/externalFactor.service.js";

// FORECAST SERVICE
// Base forecast: WalletWise financial behaviour.
// Adjusted forecast: relevant external economic factors.
// This service never mutates financial data.

const toNumber = (value) => {
  const number = Number(value ?? 0);
  return Number.isFinite(number) ? number : 0;
};

const toCents = (value) => Math.round(toNumber(value) * 100);

const formatMoney = (cents) => (cents / 100).toFixed(2);

const formatPercentage = (value) => Number(toNumber(value).toFixed(2));

const applyPercentage = (cents, percentage) =>
  Math.round(cents * (1 + toNumber(percentage) / 100));

const getDaysInMonth = (year, month) =>
  new Date(Date.UTC(year, month, 0)).getUTCDate();

const getPeriodContext = (year, month, asOf) => {
  const asOfDate = asOf ? new Date(asOf) : new Date();
  const monthStart = new Date(Date.UTC(year, month - 1, 1));
  const nextMonthStart = new Date(Date.UTC(year, month, 1));
  const daysInMonth = getDaysInMonth(year, month);

  if (asOfDate < monthStart) {
    return {
      state: "FUTURE",
      daysInMonth,
      daysElapsed: 0,
      daysRemaining: daysInMonth,
      monthProgressPercentage: 0,
      asOf: asOfDate,
    };
  }

  if (asOfDate >= nextMonthStart) {
    return {
      state: "PAST",
      daysInMonth,
      daysElapsed: daysInMonth,
      daysRemaining: 0,
      monthProgressPercentage: 100,
      asOf: asOfDate,
    };
  }

  const currentDay = asOfDate.getUTCDate();
  const daysElapsed = Math.min(Math.max(currentDay, 1), daysInMonth);

  return {
    state: "CURRENT",
    daysInMonth,
    daysElapsed,
    daysRemaining: Math.max(daysInMonth - daysElapsed, 0),
    monthProgressPercentage: formatPercentage(
      (daysElapsed / daysInMonth) * 100,
    ),
    asOf: asOfDate,
  };
};

const getConfidence = (period) => {
  if (period.state === "PAST") return "FINAL";
  if (period.state === "FUTURE") return "LOW";
  if (period.daysElapsed <= 5) return "LOW";
  if (period.daysElapsed <= 14) return "MEDIUM";
  return "HIGH";
};

const projectAmount = (actualCents, plannedFallbackCents, period) => {
  if (period.state === "PAST") return actualCents;
  if (period.state === "FUTURE") return plannedFallbackCents;
  if (period.daysElapsed <= 0) return plannedFallbackCents;

  return Math.round((actualCents / period.daysElapsed) * period.daysInMonth);
};

const getForecastStatus = (expectedIncomeCents, remainingCents) => {
  if (remainingCents < 0) return "SHORTFALL";
  if (expectedIncomeCents <= 0) return "NO_INCOME";

  const percentage = (remainingCents / expectedIncomeCents) * 100;

  return percentage < 10 ? "TIGHT" : "HEALTHY";
};

const getCategoryRisk = (projectedCents, budgetCents) => {
  if (budgetCents <= 0) return "UNBUDGETED";

  const percentage = (projectedCents / budgetCents) * 100;

  if (percentage > 100) return "OVER_BUDGET";
  if (percentage >= 90) return "HIGH";
  if (percentage >= 75) return "MEDIUM";
  return "LOW";
};

const hasExternalFactor = (externalFactors, type) =>
  externalFactors?.factors?.some((factor) => factor.type === type) ?? false;

const getCategoryAdjustment = (categoryName, externalFactors) => {
  const name = String(categoryName ?? "").toLowerCase();
  const adjustments = externalFactors?.adjustments ?? {};

  const isFuel =
    name.includes("fuel") || name.includes("petrol") || name.includes("diesel");

  if (isFuel && hasExternalFactor(externalFactors, "FUEL_PRICE")) {
    return {
      type: "FUEL_PRICE",
      percentage: toNumber(adjustments.fuelPercentage),
    };
  }

  const isUtilities =
    name.includes("electric") ||
    name.includes("utilities") ||
    name.includes("eskom");

  if (isUtilities && hasExternalFactor(externalFactors, "ELECTRICITY")) {
    return {
      type: "ELECTRICITY",
      percentage: toNumber(adjustments.utilitiesPercentage),
    };
  }

  if (hasExternalFactor(externalFactors, "INFLATION")) {
    return {
      type: "INFLATION",
      percentage: toNumber(adjustments.generalSpendingPercentage),
    };
  }

  return null;
};

const buildCategoryForecasts = (plan, period, externalFactors) => {
  const allocations = plan.budget?.allocations ?? [];

  return allocations
    .map((allocation) => {
      const budgetCents = toCents(allocation.planned);
      const actualCents = toCents(allocation.spent);

      const baseProjectedCents = projectAmount(
        actualCents,
        budgetCents,
        period,
      );

      const adjustment = getCategoryAdjustment(
        allocation.category,
        externalFactors,
      );

      const adjustedProjectedCents = adjustment
        ? applyPercentage(baseProjectedCents, adjustment.percentage)
        : baseProjectedCents;

      const baseUsagePercentage =
        budgetCents > 0
          ? formatPercentage((baseProjectedCents / budgetCents) * 100)
          : 0;

      const adjustedUsagePercentage =
        budgetCents > 0
          ? formatPercentage((adjustedProjectedCents / budgetCents) * 100)
          : 0;

      return {
        categoryId: allocation.categoryId,
        category: allocation.category,
        budget: formatMoney(budgetCents),
        spentSoFar: formatMoney(actualCents),
        baseProjected: formatMoney(baseProjectedCents),
        baseUsagePercentage,
        baseRisk: getCategoryRisk(baseProjectedCents, budgetCents),
        externalAdjustment: adjustment
          ? {
              type: adjustment.type,
              percentage: adjustment.percentage,
            }
          : null,
        adjustedProjected: formatMoney(adjustedProjectedCents),
        adjustedUsagePercentage,
        adjustedRisk: getCategoryRisk(adjustedProjectedCents, budgetCents),
        projectedOverspend: formatMoney(
          Math.max(adjustedProjectedCents - budgetCents, 0),
        ),
        projectedRemaining: formatMoney(
          Math.max(budgetCents - adjustedProjectedCents, 0),
        ),
      };
    })
    .sort((a, b) => b.adjustedUsagePercentage - a.adjustedUsagePercentage);
};

const buildUnbudgetedForecasts = (plan, period, externalFactors) => {
  const categories = plan.budget?.unbudgetedCategories ?? [];

  return categories
    .map((category) => {
      const actualCents = toCents(category.spent);
      const baseProjectedCents = projectAmount(actualCents, 0, period);

      const adjustment = getCategoryAdjustment(
        category.category,
        externalFactors,
      );

      const adjustedProjectedCents = adjustment
        ? applyPercentage(baseProjectedCents, adjustment.percentage)
        : baseProjectedCents;

      return {
        categoryId: category.categoryId,
        category: category.category,
        spentSoFar: formatMoney(actualCents),
        baseProjected: formatMoney(baseProjectedCents),
        externalAdjustment: adjustment
          ? {
              type: adjustment.type,
              percentage: adjustment.percentage,
            }
          : null,
        adjustedProjected: formatMoney(adjustedProjectedCents),
      };
    })
    .sort((a, b) => Number(b.adjustedProjected) - Number(a.adjustedProjected));
};

const buildGoalForecasts = (plan) => {
  const goals = plan.goals?.goals ?? [];

  return goals.map((goal) => {
    const currentCents = toCents(goal.currentAmount);
    const contributionCents = toCents(goal.requiredMonthlyContribution);
    const targetCents = toCents(goal.targetAmount);

    const projectedCents = Math.min(
      currentCents + contributionCents,
      targetCents,
    );

    const projectedProgress =
      targetCents > 0
        ? formatPercentage((projectedCents / targetCents) * 100)
        : 0;

    return {
      goalId: goal.id,
      name: goal.name,
      targetAmount: formatMoney(targetCents),
      currentAmount: formatMoney(currentCents),
      monthlyContribution: formatMoney(contributionCents),
      projectedAfterContribution: formatMoney(projectedCents),
      currentProgressPercentage: formatPercentage(goal.progressPercentage),
      projectedProgressPercentage: projectedProgress,
      monthsRemaining: goal.monthsRemaining,
      targetDate: goal.targetDate,
      status: goal.status,
    };
  });
};

const buildDebtForecasts = (plan, externalFactors) => {
  const debts = plan.debts?.debts ?? [];

  const hasInterestFactor = hasExternalFactor(externalFactors, "INTEREST_RATE");

  const interestAdjustmentPercentage = hasInterestFactor
    ? toNumber(externalFactors?.adjustments?.debtInterestPercentage)
    : 0;

  return debts.map((debt) => {
    const balanceCents = toCents(debt.currentBalance);
    const baseInterestCents = toCents(debt.estimatedMonthlyInterest);
    const paymentCents = toCents(debt.plannedMonthlyPayment);

    const baseProjectedBalanceCents = Math.max(
      balanceCents + baseInterestCents - paymentCents,
      0,
    );

    const adjustedInterestCents = hasInterestFactor
      ? Math.max(
          applyPercentage(baseInterestCents, interestAdjustmentPercentage),
          0,
        )
      : baseInterestCents;

    const adjustedProjectedBalanceCents = Math.max(
      balanceCents + adjustedInterestCents - paymentCents,
      0,
    );

    const adjustedPrincipalReductionCents = Math.max(
      balanceCents - adjustedProjectedBalanceCents,
      0,
    );

    let balanceDirection = "UNCHANGED";

    if (adjustedProjectedBalanceCents < balanceCents) {
      balanceDirection = "DECREASING";
    }

    if (adjustedProjectedBalanceCents > balanceCents) {
      balanceDirection = "INCREASING";
    }

    return {
      debtId: debt.id,
      name: debt.name,
      debtType: debt.debtType,
      currentBalance: formatMoney(balanceCents),
      plannedPayment: formatMoney(paymentCents),
      interestRate: debt.interestRate,
      baseEstimatedInterest: formatMoney(baseInterestCents),
      baseProjectedNextBalance: formatMoney(baseProjectedBalanceCents),
      externalAdjustment: hasInterestFactor
        ? {
            type: "INTEREST_RATE",
            percentage: interestAdjustmentPercentage,
          }
        : null,
      adjustedEstimatedInterest: formatMoney(adjustedInterestCents),
      adjustedProjectedNextBalance: formatMoney(adjustedProjectedBalanceCents),
      estimatedPrincipalReduction: formatMoney(adjustedPrincipalReductionCents),
      balanceDirection,
      payoffProgressPercentage: debt.payoffProgressPercentage,
    };
  });
};

const sumForecastField = (items, field) =>
  items.reduce((total, item) => total + toCents(item[field]), 0);

// Pure forecast builder.
// It operates on supplied financial and economic evidence.
const buildMonthlyForecastFromInputs = ({
  plan,
  externalFactors,
  year,
  month,
  asOf = new Date(),
}) => {
  if (!plan || typeof plan !== "object") {
    throw new TypeError("A Financial Plan is required to build a Forecast.");
  }

  if (
    plan.period &&
    (Number(plan.period.year) !== Number(year) ||
      Number(plan.period.month) !== Number(month))
  ) {
    throw new Error(
      "The supplied Financial Plan period does not match Forecast.",
    );
  }

  const period = getPeriodContext(year, month, asOf);
  const confidence = getConfidence(period);

  const categories = buildCategoryForecasts(plan, period, externalFactors);

  const unbudgetedCategories = buildUnbudgetedForecasts(
    plan,
    period,
    externalFactors,
  );

  const baseBudgetedSpendingCents = sumForecastField(
    categories,
    "baseProjected",
  );

  const baseUnbudgetedSpendingCents = sumForecastField(
    unbudgetedCategories,
    "baseProjected",
  );

  const baseProjectedTransactionSpendingCents =
    baseBudgetedSpendingCents + baseUnbudgetedSpendingCents;

  const adjustedBudgetedSpendingCents = sumForecastField(
    categories,
    "adjustedProjected",
  );

  const adjustedUnbudgetedSpendingCents = sumForecastField(
    unbudgetedCategories,
    "adjustedProjected",
  );

  const adjustedProjectedTransactionSpendingCents =
    adjustedBudgetedSpendingCents + adjustedUnbudgetedSpendingCents;

  const scheduledBillsCents = toCents(plan.planned?.billCommitments);

  const outstandingBillsCents = toCents(
    plan.planned?.outstandingBillCommitments ?? plan.planned?.billCommitments,
  );

  const forecastBillsCents =
    period.state === "CURRENT" ? outstandingBillsCents : scheduledBillsCents;

  const billCommitmentBasis =
    period.state === "CURRENT" ? "OUTSTANDING_ONLY" : "FULL_SCHEDULED";

  const goalsCents = toCents(plan.planned?.activeGoalContribution);

  const debtPaymentsCents = toCents(plan.planned?.debtRepayments);

  const knownCommitmentsCents =
    forecastBillsCents + goalsCents + debtPaymentsCents;

  const expectedIncomeCents = toCents(plan.planned?.expectedIncome);

  const baseTotalOutflowCents =
    baseProjectedTransactionSpendingCents + knownCommitmentsCents;

  const baseRemainingCents = expectedIncomeCents - baseTotalOutflowCents;

  const baseShortfallCents =
    baseRemainingCents < 0 ? Math.abs(baseRemainingCents) : 0;

  const baseForecastStatus = getForecastStatus(
    expectedIncomeCents,
    baseRemainingCents,
  );

  const adjustedTotalOutflowCents =
    adjustedProjectedTransactionSpendingCents + knownCommitmentsCents;

  const adjustedRemainingCents =
    expectedIncomeCents - adjustedTotalOutflowCents;

  const adjustedShortfallCents =
    adjustedRemainingCents < 0 ? Math.abs(adjustedRemainingCents) : 0;

  const adjustedForecastStatus = getForecastStatus(
    expectedIncomeCents,
    adjustedRemainingCents,
  );

  const baseBufferPercentage =
    expectedIncomeCents > 0 && baseRemainingCents > 0
      ? formatPercentage((baseRemainingCents / expectedIncomeCents) * 100)
      : 0;

  const adjustedBufferPercentage =
    expectedIncomeCents > 0 && adjustedRemainingCents > 0
      ? formatPercentage((adjustedRemainingCents / expectedIncomeCents) * 100)
      : 0;

  const baseCategoriesAtRisk = categories.filter(
    (category) =>
      category.baseRisk === "OVER_BUDGET" || category.baseRisk === "HIGH",
  );

  const adjustedCategoriesAtRisk = categories.filter(
    (category) =>
      category.adjustedRisk === "OVER_BUDGET" ||
      category.adjustedRisk === "HIGH",
  );

  const goalForecasts = buildGoalForecasts(plan);
  const debtForecasts = buildDebtForecasts(plan, externalFactors);

  let projectionBasis = "ACTUAL_PACE";

  if (period.state === "PAST") {
    projectionBasis = "FINAL_ACTUAL";
  }

  if (period.state === "FUTURE") {
    projectionBasis = "PLANNED_BASELINE";
  }

  const externalFactorsApplied = externalFactors.hasExternalFactors === true;

  return {
    period: {
      year,
      month,
      state: period.state,
      daysInMonth: period.daysInMonth,
      daysElapsed: period.daysElapsed,
      daysRemaining: period.daysRemaining,
      monthProgressPercentage: period.monthProgressPercentage,
      asOf: period.asOf,
    },

    forecastStatus: adjustedForecastStatus,
    baseForecastStatus,
    adjustedForecastStatus,
    confidence,
    projectionBasis,
    externalFactorsApplied,
    externalFactors,

    baseForecast: {
      expectedIncome: formatMoney(expectedIncomeCents),
      projectedTransactionSpending: formatMoney(
        baseProjectedTransactionSpendingCents,
      ),
      knownCommitments: formatMoney(knownCommitmentsCents),
      billCommitments: formatMoney(forecastBillsCents),
      billCommitmentBasis,
      projectedTotalOutflow: formatMoney(baseTotalOutflowCents),
      projectedRemaining: formatMoney(Math.max(baseRemainingCents, 0)),
      projectedShortfall: formatMoney(baseShortfallCents),
      projectedBufferPercentage: baseBufferPercentage,
      status: baseForecastStatus,
    },

    adjustedForecast: {
      expectedIncome: formatMoney(expectedIncomeCents),
      projectedTransactionSpending: formatMoney(
        adjustedProjectedTransactionSpendingCents,
      ),
      knownCommitments: formatMoney(knownCommitmentsCents),
      billCommitments: formatMoney(forecastBillsCents),
      billCommitmentBasis,
      projectedTotalOutflow: formatMoney(adjustedTotalOutflowCents),
      projectedRemaining: formatMoney(Math.max(adjustedRemainingCents, 0)),
      projectedShortfall: formatMoney(adjustedShortfallCents),
      projectedBufferPercentage: adjustedBufferPercentage,
      status: adjustedForecastStatus,
    },

    summary: {
      expectedIncome: formatMoney(expectedIncomeCents),
      actualSpendingSoFar: plan.actual?.actualSpending ?? "0.00",
      baseProjectedTransactionSpending: formatMoney(
        baseProjectedTransactionSpendingCents,
      ),
      adjustedProjectedTransactionSpending: formatMoney(
        adjustedProjectedTransactionSpendingCents,
      ),
      projectedTransactionSpending: formatMoney(
        adjustedProjectedTransactionSpendingCents,
      ),
      expectedBills: formatMoney(scheduledBillsCents),
      outstandingBills: formatMoney(outstandingBillsCents),
      forecastBillCommitments: formatMoney(forecastBillsCents),
      billCommitmentBasis,
      expectedGoalContributions: formatMoney(goalsCents),
      expectedDebtRepayments: formatMoney(debtPaymentsCents),
      projectedKnownCommitments: formatMoney(knownCommitmentsCents),
      baseProjectedTotalOutflow: formatMoney(baseTotalOutflowCents),
      adjustedProjectedTotalOutflow: formatMoney(adjustedTotalOutflowCents),
      projectedTotalOutflow: formatMoney(adjustedTotalOutflowCents),
      baseProjectedRemaining: formatMoney(Math.max(baseRemainingCents, 0)),
      adjustedProjectedRemaining: formatMoney(
        Math.max(adjustedRemainingCents, 0),
      ),
      projectedRemaining: formatMoney(Math.max(adjustedRemainingCents, 0)),
      projectedShortfall: formatMoney(adjustedShortfallCents),
      projectedBufferPercentage: adjustedBufferPercentage,
    },

    categoryForecast: {
      categoryCount: categories.length,
      baseCategoriesAtRisk: baseCategoriesAtRisk.length,
      adjustedCategoriesAtRisk: adjustedCategoriesAtRisk.length,
      categoriesAtRisk: adjustedCategoriesAtRisk.length,
      categories,
    },

    unbudgetedForecast: {
      categoryCount: unbudgetedCategories.length,
      baseProjectedTotal: formatMoney(baseUnbudgetedSpendingCents),
      adjustedProjectedTotal: formatMoney(adjustedUnbudgetedSpendingCents),
      categories: unbudgetedCategories,
    },

    goalForecasts,
    debtForecasts,

    assumptions: [
      "Current-month spending is projected using average daily spending pace.",
      "Future months use the user's existing category budget as the baseline until actual transactions exist.",
      "Specific external factors take priority over general inflation.",
      "Fuel-price changes are applied to Fuel-related category forecasts.",
      "Electricity changes are applied to Utilities or Electricity-related category forecasts.",
      "General inflation is applied to categories without a more specific external factor.",
      "Interest-rate changes adjust estimated debt interest and projected debt balances.",
      "Exchange-rate changes are currently informational and do not automatically alter spending forecasts.",
      "Scheduled bills remain part of the monthly plan, but current-month forecasts reserve only bills that remain outstanding after deterministic bill-to-transaction matching.",
      "Future-month forecasts use the full scheduled bill amount because no current-month payment evidence exists yet.",
      "Savings goals and planned debt payments remain fixed known commitments unless the user changes them.",
      "External factors never modify the user's actual Budget.",
      "Goal projections assume the required monthly contribution is made.",
      "Debt transaction matching is not yet implemented, so debt-related cash projections may remain conservative.",
    ],
  };
};

// Existing public API is retained.
// The optional fifth argument allows Financial Plan reuse.
const getMonthlyForecast = async (
  workspaceId,
  year,
  month,
  asOf = new Date(),
  { financialPlan = null } = {},
) => {
  const [plan, externalFactors] = await Promise.all([
    financialPlan ??
      financialPlanService.getMonthlyFinancialPlan(workspaceId, year, month),
    externalFactorService.getMonthlyFactors(workspaceId, year, month),
  ]);

  return buildMonthlyForecastFromInputs({
    plan,
    externalFactors,
    year,
    month,
    asOf,
  });
};

const forecastService = {
  getMonthlyForecast,
  buildMonthlyForecastFromInputs,
};

export { getMonthlyForecast, buildMonthlyForecastFromInputs };

export default forecastService;
