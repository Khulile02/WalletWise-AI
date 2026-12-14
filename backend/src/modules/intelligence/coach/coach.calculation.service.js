// WALLETWISE COACH CALCULATION SERVICE
//
// Financial arithmetic belongs here.
//
// The LLM may explain these values but must not create
// its own financial calculations.

// MONEY HELPERS

const toCents = (value) => {
  const number = Number(value ?? 0);

  if (!Number.isFinite(number)) {
    return 0;
  }

  return Math.round(number * 100);
};

const formatMoney = (cents) => {
  return (cents / 100).toFixed(2);
};

const formatPercentage = (value) => {
  const number = Number(value ?? 0);

  if (!Number.isFinite(number)) {
    return null;
  }

  return Number(number.toFixed(2));
};

// PERIOD KEY

const periodKey = ({ year, month }) => {
  return `${year}-${String(month).padStart(2, "0")}`;
};

// FIND MONTH

const findMonth = (months, period) => {
  if (!period) {
    return null;
  }

  const key = periodKey(period);

  return months.find((item) => item.month === key) ?? null;
};

// DETERMINE MONTHLY METRIC

const determineMonthlyMetric = (message) => {
  const text = String(message ?? "").toLowerCase();

  if (/\bincome\b|\bearned\b|\bearn\b|\bsalary\b/.test(text)) {
    return {
      key: "income",
      label: "income",
    };
  }

  if (/\bnet cash flow\b|\bmoney left\b/.test(text)) {
    return {
      key: "netCashFlow",

      label: "net cash flow",
    };
  }

  return {
    key: "spending",
    label: "spending",
  };
};

// MONTHLY DIFFERENCE

const buildMonthlyDifference = ({ message, queryPlan, context }) => {
  const periods = queryPlan.requestedPeriods ?? [];

  if (periods.length < 2) {
    return null;
  }

  const months = context?.historicalAnalytics?.months ?? [];

  const first = findMonth(months, periods[0]);

  const second = findMonth(months, periods[1]);

  if (!first || !second) {
    return null;
  }

  const metric = determineMonthlyMetric(message);

  const firstCents = toCents(first[metric.key]);

  const secondCents = toCents(second[metric.key]);

  const signedDifference = firstCents - secondCents;

  let direction = "EQUAL";

  if (signedDifference > 0) {
    direction = "HIGHER";
  }

  if (signedDifference < 0) {
    direction = "LOWER";
  }

  return {
    code: "MONTHLY_DIFFERENCE",

    metric: metric.label,

    firstPeriod: first.month,

    secondPeriod: second.month,

    firstAmount: formatMoney(firstCents),

    secondAmount: formatMoney(secondCents),

    differenceAmount: formatMoney(Math.abs(signedDifference)),

    amount: formatMoney(Math.abs(signedDifference)),

    direction,

    meaning: `${first.month} ${metric.label} compared with ${second.month}.`,
  };
};

// MONTHLY AVERAGE

const buildMonthlyAverage = ({ message, context }) => {
  const months = context?.historicalAnalytics?.months ?? [];

  if (months.length === 0) {
    return null;
  }

  const metric = determineMonthlyMetric(message);

  const totalCents = months.reduce(
    (total, item) => total + toCents(item[metric.key]),
    0,
  );

  const averageCents = Math.round(totalCents / months.length);

  return {
    code: "MONTHLY_AVERAGE",

    metric: metric.label,

    monthCount: months.length,

    averageAmount: formatMoney(averageCents),

    amount: formatMoney(averageCents),

    meaning: `Average monthly ${metric.label} across the available WalletWise history.`,
  };
};

// NORMALIZE BUDGET ALLOCATION
//
// Current Financial Plan allocation shape:
//
// {
//   category,
//   planned,
//   spent,
//   remaining,
//   percentageUsed,
//   status
// }

const normalizeBudgetAllocation = (allocation) => {
  const plannedCents = toCents(
    allocation?.planned ?? allocation?.plannedAmount ?? 0,
  );

  const spentCents = toCents(allocation?.spent ?? allocation?.spentAmount ?? 0);

  const differenceCents = spentCents - plannedCents;

  let status = allocation?.status ?? null;

  if (differenceCents > 0) {
    status = "OVER_BUDGET";
  } else if (differenceCents < 0) {
    status = "UNDER_BUDGET";
  } else {
    status = status ?? "ON_BUDGET";
  }

  let percentageUsed = formatPercentage(allocation?.percentageUsed);

  if (percentageUsed === null && plannedCents > 0) {
    percentageUsed = formatPercentage((spentCents / plannedCents) * 100);
  }

  return {
    category: allocation?.category ?? "Unknown",

    plannedAmount: formatMoney(plannedCents),

    spentAmount: formatMoney(spentCents),

    remainingAmount: formatMoney(Math.max(plannedCents - spentCents, 0)),

    overByAmount: formatMoney(Math.max(differenceCents, 0)),

    underByAmount: formatMoney(Math.max(-differenceCents, 0)),

    percentageUsed,

    status,
  };
};

// CATEGORY BUDGET OVERRUN

const buildBudgetOverrun = (context) => {
  const budget = context?.budget;

  if (!budget) {
    return null;
  }

  const allocations = (budget.allocations ?? []).map(normalizeBudgetAllocation);

  const overBudgetCategories = allocations
    .filter((allocation) => toCents(allocation.overByAmount) > 0)
    .sort((a, b) => toCents(b.overByAmount) - toCents(a.overByAmount));

  const totalOverrunCents = overBudgetCategories.reduce(
    (total, allocation) => total + toCents(allocation.overByAmount),
    0,
  );

  const totalPlannedCents = toCents(budget.categoryBudgetTotal);

  const totalBudgetedSpentCents = toCents(budget.budgetedSpending);

  const overallDifferenceCents = totalBudgetedSpentCents - totalPlannedCents;

  return {
    code: "BUDGET_OVERRUN",

    categoryBudgetAmount: formatMoney(totalPlannedCents),

    budgetedCategorySpendingAmount: formatMoney(totalBudgetedSpentCents),

    overallOverByAmount: formatMoney(Math.max(overallDifferenceCents, 0)),

    overallUnderByAmount: formatMoney(Math.max(-overallDifferenceCents, 0)),

    budgetUsagePercentage: formatPercentage(budget.budgetUsagePercentage),

    overBudgetCategoryCount: overBudgetCategories.length,

    overBudgetCategories,

    totalCategoryOverrunAmount: formatMoney(totalOverrunCents),

    meaning: "WalletWise-calculated category budget overruns.",
  };
};

// COMBINED CATEGORY TOTAL

const buildCombinedCategoryTotal = (context) => {
  const focused = context?.query?.focusEntities?.categories ?? [];

  if (focused.length < 2) {
    return null;
  }

  const categories = context?.categoryAnalytics?.categories ?? [];

  const selected = categories.filter((item) => focused.includes(item.category));

  if (selected.length < 2) {
    return null;
  }

  const totalCents = selected.reduce(
    (total, item) => total + toCents(item.amount),
    0,
  );

  return {
    code: "COMBINED_CATEGORY_SPENDING",

    categories: selected.map((item) => item.category),

    combinedAmount: formatMoney(totalCents),

    amount: formatMoney(totalCents),

    meaning: "Combined WalletWise spending for the selected categories.",
  };
};

// COMBINED MERCHANT TOTAL

const buildCombinedMerchantTotal = (context) => {
  const focused = context?.query?.focusEntities?.merchants ?? [];

  if (focused.length < 2) {
    return null;
  }

  const merchants = context?.merchantAnalytics?.merchants ?? [];

  const selected = merchants.filter((item) => focused.includes(item.merchant));

  if (selected.length < 2) {
    return null;
  }

  const totalCents = selected.reduce(
    (total, item) => total + toCents(item.amount),
    0,
  );

  return {
    code: "COMBINED_MERCHANT_SPENDING",

    merchants: selected.map((item) => item.merchant),

    combinedAmount: formatMoney(totalCents),

    amount: formatMoney(totalCents),

    meaning: "Combined WalletWise spending for the selected merchants.",
  };
};

// PERCENT OF TOTAL

const buildPercentOfTotal = (context) => {
  const totalSpending = Number(context?.monthlySummary?.totalSpending ?? 0);

  if (!Number.isFinite(totalSpending) || totalSpending <= 0) {
    return null;
  }

  const merchant = context?.merchantAnalytics?.merchants?.[0];

  if (merchant) {
    const merchantAmount = Number(merchant.amount);

    const percentage = (merchantAmount / totalSpending) * 100;

    return {
      code: "MERCHANT_SHARE_OF_SPENDING",

      merchant: merchant.merchant,

      merchantAmount: Number(merchantAmount).toFixed(2),

      totalSpendingAmount: Number(totalSpending).toFixed(2),

      percentage: formatPercentage(percentage),

      meaning: "Merchant spending as a percentage of total monthly spending.",
    };
  }

  const category = context?.categoryAnalytics?.categories?.[0];

  if (category) {
    const categoryAmount = Number(category.amount);

    const percentage = (categoryAmount / totalSpending) * 100;

    return {
      code: "CATEGORY_SHARE_OF_SPENDING",

      category: category.category,

      categoryAmount: Number(categoryAmount).toFixed(2),

      totalSpendingAmount: Number(totalSpending).toFixed(2),

      percentage: formatPercentage(percentage),

      meaning: "Category spending as a percentage of total monthly spending.",
    };
  }

  return null;
};

// CALCULATE

const calculate = ({ message, queryPlan, context }) => {
  const facts = [];

  const requested = queryPlan.calculations ?? [];

  // ====================================================
  // DIFFERENCE
  // ====================================================

  if (requested.includes("DIFFERENCE")) {
    const result = buildMonthlyDifference({
      message,
      queryPlan,
      context,
    });

    if (result) {
      facts.push(result);
    }
  }

  // ====================================================
  // AVERAGE
  // ====================================================

  if (requested.includes("AVERAGE")) {
    const result = buildMonthlyAverage({
      message,
      context,
    });

    if (result) {
      facts.push(result);
    }
  }

  // ====================================================
  // BUDGET OVERRUN
  // ====================================================

  if (requested.includes("BUDGET_OVERRUN")) {
    const result = buildBudgetOverrun(context);

    if (result) {
      facts.push(result);
    }
  }

  // ====================================================
  // COMBINED TOTAL
  // ====================================================

  if (requested.includes("COMBINED_TOTAL")) {
    const categoryResult = buildCombinedCategoryTotal(context);

    if (categoryResult) {
      facts.push(categoryResult);
    }

    const merchantResult = buildCombinedMerchantTotal(context);

    if (merchantResult) {
      facts.push(merchantResult);
    }
  }

  // ====================================================
  // PERCENT OF TOTAL
  // ====================================================

  if (requested.includes("PERCENT_OF_TOTAL")) {
    const result = buildPercentOfTotal(context);

    if (result) {
      facts.push(result);
    }
  }

  return facts;
};

// EXPORT

const coachCalculationService = {
  calculate,
};

export default coachCalculationService;
