import financialPlanService from "../../../services/planning/financialPlan.service.js";

const toNumber = (value) => {
  const number = Number(value ?? 0);
  return Number.isFinite(number) ? number : 0;
};

const formatMoney = (value) => toNumber(value).toFixed(2);
const formatPercentage = (value) => Number(toNumber(value).toFixed(2));

const createInsight = ({
  code,
  type,
  severity,
  title,
  message,
  value = null,
  percentage = null,
  category = null,
  entityId = null,
  action = null,
  evidence = null,
}) => ({
  code,
  type,
  severity,
  title,
  message,
  value,
  percentage,
  category,
  entityId,
  action,
  evidence,
});

const severityPriority = {
  CRITICAL: 1,
  WARNING: 2,
  INFO: 3,
  POSITIVE: 4,
};

const buildPlanStatusInsight = (plan) => {
  const remainingBuffer = toNumber(plan.planned?.remainingBuffer);
  const shortfall = toNumber(plan.planned?.shortfall);

  if (plan.status === "SHORTFALL") {
    return createInsight({
      code: "PLAN_SHORTFALL",
      type: "FINANCIAL_PLAN",
      severity: "CRITICAL",
      title: "Your monthly plan has a shortfall",
      message:
        `Your planned commitments exceed your expected income by ` +
        `R${formatMoney(shortfall)}.`,
      value: formatMoney(shortfall),
      action:
        "Review your category budget, bills, savings goals or debt repayments.",
    });
  }

  if (plan.status === "TIGHT") {
    return createInsight({
      code: "PLAN_TIGHT",
      type: "FINANCIAL_PLAN",
      severity: "WARNING",
      title: "Your monthly plan is tight",
      message:
        `Only R${formatMoney(remainingBuffer)} remains ` +
        `after your planned commitments.`,
      value: formatMoney(remainingBuffer),
      action:
        "Keep additional discretionary spending low or review your monthly commitments.",
    });
  }

  if (plan.status === "NO_INCOME") {
    return createInsight({
      code: "NO_EXPECTED_INCOME",
      type: "FINANCIAL_PLAN",
      severity: "WARNING",
      title: "No expected income is configured",
      message:
        "WalletWise cannot fully evaluate your monthly plan without expected income.",
      action: "Add expected monthly income to your budget.",
    });
  }

  return createInsight({
    code: "PLAN_HEALTHY",
    type: "FINANCIAL_PLAN",
    severity: "POSITIVE",
    title: "Your monthly plan is healthy",
    message:
      `R${formatMoney(remainingBuffer)} remains ` +
      `after your planned commitments.`,
    value: formatMoney(remainingBuffer),
  });
};

const buildOverallBudgetInsight = (plan) => {
  const rawLimit = plan.budget?.monthlyLimit;
  const rawSpent = plan.budget?.actualSpending;

  if (
    rawLimit === null ||
    rawLimit === undefined ||
    rawLimit === "" ||
    rawSpent === null ||
    rawSpent === undefined ||
    rawSpent === ""
  ) {
    return null;
  }

  const monthlyLimit = Number(rawLimit);
  const actualSpending = Number(rawSpent);

  if (
    !Number.isFinite(monthlyLimit) ||
    !Number.isFinite(actualSpending) ||
    monthlyLimit <= 0 ||
    actualSpending < 0
  ) {
    return null;
  }

  const limitCents = Math.round(monthlyLimit * 100);
  const spentCents = Math.round(actualSpending * 100);

  if (limitCents <= 0) return null;

  const remainingCents = limitCents - spentCents;
  const overBudgetCents = Math.max(spentCents - limitCents, 0);
  const percentage = Number(((spentCents / limitCents) * 100).toFixed(2));

  const evidence = {
    period: plan.period ?? plan.budget?.period ?? null,
    source: "FINANCIAL_PLAN",
    monthlyLimit: formatMoney(monthlyLimit),
    actualSpending: formatMoney(actualSpending),
    remainingOverallBudget: (remainingCents / 100).toFixed(2),
    overBudgetAmount: (overBudgetCents / 100).toFixed(2),
    percentageUsed: percentage,
  };

  if (spentCents > limitCents) {
    return createInsight({
      code: "OVERALL_BUDGET_EXCEEDED",
      type: "BUDGET",
      severity: "CRITICAL",
      title: "Your overall monthly budget has been exceeded",
      message:
        `Your overall limit is R${formatMoney(monthlyLimit)}, ` +
        `but actual spending is R${formatMoney(actualSpending)}. ` +
        `You are R${(overBudgetCents / 100).toFixed(2)} ` +
        `over budget (${percentage}% used).`,
      value: formatMoney(actualSpending),
      percentage,
      action:
        "Review your largest expense categories and reduce spending before increasing budget allocations.",
      evidence,
    });
  }

  if (percentage >= 80) {
    return createInsight({
      code: "OVERALL_BUDGET_NEAR_LIMIT",
      type: "BUDGET",
      severity: "WARNING",
      title: "You are approaching your overall monthly budget",
      message:
        `You have used ${percentage}% of your ` +
        `R${formatMoney(monthlyLimit)} overall spending limit. ` +
        `R${(remainingCents / 100).toFixed(2)} remains.`,
      value: formatMoney(actualSpending),
      percentage,
      action:
        "Monitor your remaining spending and prioritise essential expenses.",
      evidence,
    });
  }

  return null;
};

const buildBudgetCategoryInsights = (plan) => {
  const insights = [];
  const allocations = plan.budget?.allocations ?? [];

  for (const allocation of allocations) {
    const percentage = formatPercentage(allocation.percentageUsed);

    if (allocation.status === "OVER_BUDGET" || percentage > 100) {
      const planned = toNumber(allocation.planned);
      const spent = toNumber(allocation.spent);
      const overAmount = Math.max(spent - planned, 0);

      insights.push(
        createInsight({
          code: "CATEGORY_OVER_BUDGET",
          type: "BUDGET",
          severity: "CRITICAL",
          title: `${allocation.category} is over budget`,
          message:
            `You have used ${percentage}% of the ` +
            `${allocation.category} budget and are ` +
            `R${formatMoney(overAmount)} over the planned amount.`,
          value: formatMoney(spent),
          percentage,
          category: allocation.category,
          entityId: allocation.categoryId,
          action: `Reduce ${allocation.category} spending or review the category allocation.`,
        }),
      );

      continue;
    }

    if (allocation.status === "NEAR_LIMIT" || percentage >= 80) {
      insights.push(
        createInsight({
          code: "CATEGORY_NEAR_LIMIT",
          type: "BUDGET",
          severity: "WARNING",
          title: `${allocation.category} is close to its budget limit`,
          message:
            `${percentage}% of the ${allocation.category} ` +
            `budget has already been used.`,
          value: formatMoney(allocation.spent),
          percentage,
          category: allocation.category,
          entityId: allocation.categoryId,
          action: `Monitor ${allocation.category} spending for the rest of the month.`,
        }),
      );
    }
  }

  return insights;
};

const buildBudgetRemainingInsight = (plan) => {
  const remaining = toNumber(plan.budget?.remainingCategoryBudget);
  const total = toNumber(plan.budget?.plannedCategoryTotal);

  if (total <= 0) return null;

  if (remaining < 0) {
    return createInsight({
      code: "CATEGORY_BUDGET_EXCEEDED",
      type: "BUDGET",
      severity: "CRITICAL",
      title: "Your category budget has been exceeded",
      message:
        `Budgeted categories are R${formatMoney(Math.abs(remaining))} ` +
        `over their planned total.`,
      value: formatMoney(remaining),
      action: "Review the categories that have exceeded their planned limits.",
    });
  }

  return createInsight({
    code: "BUDGET_REMAINING",
    type: "BUDGET",
    severity: "POSITIVE",
    title: "You still have category budget available",
    message:
      `R${formatMoney(remaining)} remains across ` +
      `your currently budgeted categories.`,
    value: formatMoney(remaining),
  });
};

const buildUnbudgetedSpendingInsight = (plan) => {
  const amount = toNumber(plan.budget?.unbudgetedSpending);
  if (amount <= 0) return null;

  return createInsight({
    code: "UNBUDGETED_SPENDING",
    type: "SPENDING",
    severity: "WARNING",
    title: "You have unbudgeted spending",
    message:
      `R${formatMoney(amount)} of your spending ` +
      `is outside your current category budget.`,
    value: formatMoney(amount),
    action:
      "Review whether some of these categories should be added to your recurring budget.",
  });
};

const buildUnbudgetedSpendingRateInsight = (plan) => {
  const unbudgeted = toNumber(plan.budget?.unbudgetedSpending);
  const spending = toNumber(plan.budget?.actualSpending);

  if (unbudgeted <= 0 || spending <= 0) return null;

  const percentage = formatPercentage((unbudgeted / spending) * 100);

  let severity = "INFO";
  if (percentage >= 40) severity = "WARNING";
  if (percentage >= 70) severity = "CRITICAL";

  return createInsight({
    code: "UNBUDGETED_SPENDING_RATE",
    type: "SPENDING",
    severity,
    title: `${percentage}% of your spending is unbudgeted`,
    message:
      `R${formatMoney(unbudgeted)} of ` +
      `R${formatMoney(spending)} in spending ` +
      `occurred outside your current category budget.`,
    value: formatMoney(unbudgeted),
    percentage,
    action:
      percentage >= 40
        ? "Review your recurring budget so it better reflects your normal spending."
        : null,
  });
};

const buildLargestUnbudgetedCategoryInsight = (plan) => {
  const categories = plan.budget?.unbudgetedCategories ?? [];
  if (categories.length === 0) return null;

  const largest = [...categories].sort(
    (a, b) => toNumber(b.spent) - toNumber(a.spent),
  )[0];

  return createInsight({
    code: "LARGEST_UNBUDGETED_CATEGORY",
    type: "SPENDING",
    severity: "INFO",
    title: `${largest.category} is your largest unbudgeted category`,
    message:
      `You spent R${formatMoney(largest.spent)} ` +
      `on ${largest.category} outside your current category budget.`,
    value: formatMoney(largest.spent),
    category: largest.category,
    entityId: largest.categoryId,
    action:
      "Consider whether this should become part of your regular monthly budget.",
  });
};

const buildActualSpendingRateInsight = (plan) => {
  const income = toNumber(plan.actual?.actualIncome);
  const spending = toNumber(plan.actual?.actualSpending);

  if (income <= 0) return null;

  const percentage = formatPercentage((spending / income) * 100);
  let severity = "INFO";

  if (percentage >= 90) severity = "WARNING";
  if (percentage > 100) severity = "CRITICAL";

  return createInsight({
    code: "ACTUAL_SPENDING_RATE",
    type: "CASH_FLOW",
    severity,
    title: `You have spent ${percentage}% of your actual income`,
    message:
      `Actual spending is R${formatMoney(spending)} ` +
      `against R${formatMoney(income)} of actual income.`,
    value: formatMoney(spending),
    percentage,
  });
};

const buildIncomeRetentionInsight = (plan) => {
  const income = toNumber(plan.actual?.actualIncome);
  const spending = toNumber(plan.actual?.actualSpending);

  if (income <= 0) return null;

  const retained = income - spending;
  const percentage = formatPercentage((retained / income) * 100);

  if (retained < 0) {
    return createInsight({
      code: "NEGATIVE_INCOME_RETENTION",
      type: "CASH_FLOW",
      severity: "CRITICAL",
      title: "Spending has exceeded income",
      message:
        `Spending exceeds actual income by ` +
        `R${formatMoney(Math.abs(retained))}.`,
      value: formatMoney(retained),
      percentage,
    });
  }

  return createInsight({
    code: "INCOME_RETENTION_RATE",
    type: "CASH_FLOW",
    severity: percentage >= 20 ? "POSITIVE" : "INFO",
    title: `You retained ${percentage}% of actual income after spending`,
    message:
      `R${formatMoney(retained)} remains from actual ` +
      `income before savings, debt and upcoming bill commitments.`,
    value: formatMoney(retained),
    percentage,
  });
};

const buildDebtCommitmentInsight = (plan) => {
  const percentage = formatPercentage(plan.percentages?.debtRepayments);
  const repayment = toNumber(plan.planned?.debtRepayments);

  if (repayment <= 0) return null;

  let severity = "INFO";
  if (percentage >= 30) severity = "WARNING";
  if (percentage >= 50) severity = "CRITICAL";

  return createInsight({
    code: "DEBT_COMMITMENT",
    type: "DEBT",
    severity,
    title: "Debt repayments use part of your monthly income",
    message:
      `You plan to pay R${formatMoney(repayment)} ` +
      `toward debt this month, equal to ` +
      `${percentage}% of expected income.`,
    value: formatMoney(repayment),
    percentage,
    action:
      percentage >= 30
        ? "Review whether debt repayments leave enough room for essential spending."
        : null,
  });
};

const buildExtraDebtPaymentInsights = (plan) => {
  const insights = [];

  for (const debt of plan.debts?.debts ?? []) {
    const minimum = toNumber(debt.minimumPayment);
    const planned = toNumber(debt.plannedMonthlyPayment);
    const extra = planned - minimum;

    if (extra <= 0) continue;

    insights.push(
      createInsight({
        code: "DEBT_ABOVE_MINIMUM",
        type: "DEBT",
        severity: "POSITIVE",
        title: `You are paying above the minimum on ${debt.name}`,
        message:
          `Your planned payment is R${formatMoney(planned)}, ` +
          `which is R${formatMoney(extra)} above the ` +
          `R${formatMoney(minimum)} minimum.`,
        value: formatMoney(extra),
        entityId: debt.id,
        action:
          "Maintaining payments above the minimum can reduce the time and interest required to clear the debt.",
      }),
    );
  }

  return insights;
};

const buildDebtProgressInsights = (plan) => {
  const insights = [];

  for (const debt of plan.debts?.debts ?? []) {
    if (
      debt.payoffProgressPercentage === null ||
      debt.payoffProgressPercentage === undefined
    ) {
      continue;
    }

    const percentage = formatPercentage(debt.payoffProgressPercentage);

    insights.push(
      createInsight({
        code: "DEBT_PAYOFF_PROGRESS",
        type: "DEBT",
        severity: "INFO",
        title: `${debt.name} is ${percentage}% paid off`,
        message:
          `The remaining balance is ` + `R${formatMoney(debt.currentBalance)}.`,
        value: formatMoney(debt.currentBalance),
        percentage,
        entityId: debt.id,
      }),
    );
  }

  return insights;
};

const buildDebtInterestInsight = (plan) => {
  const interest = toNumber(plan.debts?.estimatedMonthlyInterest);
  const income = toNumber(plan.planned?.expectedIncome);

  if (interest <= 0) return null;

  const percentage =
    income > 0 ? formatPercentage((interest / income) * 100) : 0;

  return createInsight({
    code: "ESTIMATED_DEBT_INTEREST",
    type: "DEBT",
    severity: percentage >= 10 ? "WARNING" : "INFO",
    title: "Your debt is generating interest",
    message:
      `Estimated monthly interest across active ` +
      `debts is approximately R${formatMoney(interest)}.`,
    value: formatMoney(interest),
    percentage,
    action:
      percentage >= 10
        ? "Review high-interest debts and consider whether additional repayments are affordable."
        : null,
  });
};

const buildGoalCommitmentInsight = (plan) => {
  const contribution = toNumber(plan.planned?.activeGoalContribution);
  if (contribution <= 0) return null;

  const percentage = formatPercentage(plan.percentages?.activeGoals);
  const goalCount = plan.goals?.activeGoalCount ?? 0;

  return createInsight({
    code: "ACTIVE_GOAL_COMMITMENT",
    type: "GOAL",
    severity: "INFO",
    title: `${goalCount} active savings goal${goalCount === 1 ? "" : "s"}`,
    message:
      `Your active goals require ` +
      `R${formatMoney(contribution)} this month, ` +
      `equal to ${percentage}% of expected income.`,
    value: formatMoney(contribution),
    percentage,
  });
};

const buildGoalProgressInsights = (plan) =>
  (plan.goals?.goals ?? []).map((goal) => {
    const percentage = formatPercentage(goal.progressPercentage);
    return createInsight({
      code: "GOAL_PROGRESS",
      type: "GOAL",
      severity: "POSITIVE",
      title: `${goal.name} is ${percentage}% complete`,
      message:
        `You have saved R${formatMoney(goal.currentAmount)} ` +
        `toward your R${formatMoney(goal.targetAmount)} target.`,
      value: formatMoney(goal.currentAmount),
      percentage,
      entityId: goal.id,
    });
  });

const buildMonthlyBillInsight = (plan) => {
  const amount = toNumber(plan.planned?.billCommitments);
  if (amount <= 0) return null;

  const count = plan.bills?.billCount ?? 0;
  const autoPay = toNumber(plan.bills?.autoPayTotal);

  return createInsight({
    code: "MONTHLY_BILLS",
    type: "BILLS",
    severity: "INFO",
    title: `${count} bill${count === 1 ? "" : "s"} due this month`,
    message:
      `Expected bills total R${formatMoney(amount)}. ` +
      `R${formatMoney(autoPay)} is marked for automatic payment.`,
    value: formatMoney(amount),
  });
};

const buildBillBurdenInsight = (plan) => {
  const percentage = formatPercentage(plan.percentages?.bills);
  const amount = toNumber(plan.planned?.billCommitments);
  if (amount <= 0) return null;

  let severity = "INFO";
  if (percentage >= 30) severity = "WARNING";
  if (percentage >= 50) severity = "CRITICAL";

  return createInsight({
    code: "BILL_BURDEN",
    type: "BILLS",
    severity,
    title: "Recurring bills use part of your monthly income",
    message:
      `Bills total R${formatMoney(amount)}, ` +
      `equal to ${percentage}% of expected income.`,
    value: formatMoney(amount),
    percentage,
  });
};

const buildAutoPayInsight = (plan) => {
  const billsTotal = toNumber(plan.bills?.totalExpected);
  const autoPayTotal = toNumber(plan.bills?.autoPayTotal);
  if (billsTotal <= 0) return null;

  const percentage = formatPercentage((autoPayTotal / billsTotal) * 100);

  return createInsight({
    code: "AUTOPAY_COVERAGE",
    type: "BILLS",
    severity: percentage === 100 ? "POSITIVE" : "INFO",
    title: `${percentage}% of this month's bills are on AutoPay`,
    message:
      `R${formatMoney(autoPayTotal)} of ` +
      `R${formatMoney(billsTotal)} in expected bills ` +
      `is marked for automatic payment.`,
    value: formatMoney(autoPayTotal),
    percentage,
  });
};

const buildCommitmentRateInsight = (plan) => {
  const percentage = formatPercentage(plan.percentages?.totalPlanned);
  const amount = toNumber(plan.planned?.totalPlanned);
  if (amount <= 0) return null;

  let severity = "INFO";
  if (percentage >= 80) severity = "WARNING";
  if (percentage >= 100) severity = "CRITICAL";

  return createInsight({
    code: "INCOME_COMMITMENT_RATE",
    type: "FINANCIAL_PLAN",
    severity,
    title: `${percentage}% of expected income is already allocated`,
    message:
      `Your budget, bills, savings goals and ` +
      `debt repayments currently require R${formatMoney(amount)}.`,
    value: formatMoney(amount),
    percentage,
    action:
      percentage >= 80
        ? "Avoid adding large new monthly commitments without reviewing your financial plan."
        : null,
  });
};

const buildBufferRateInsight = (plan) => {
  if (plan.status === "SHORTFALL") return null;

  const percentage = formatPercentage(plan.percentages?.buffer);
  const amount = toNumber(plan.planned?.remainingBuffer);

  let severity = "POSITIVE";
  if (percentage < 20) severity = "WARNING";
  if (percentage < 10) severity = "CRITICAL";

  return createInsight({
    code: "BUFFER_RATE",
    type: "FINANCIAL_PLAN",
    severity,
    title: `${percentage}% of expected income remains unallocated`,
    message: `Your planned monthly buffer is R${formatMoney(amount)}.`,
    value: formatMoney(amount),
    percentage,
    action:
      percentage < 20
        ? "Keep additional commitments low unless your income or plan changes."
        : null,
  });
};

const buildFixedCommitmentInsight = (plan) => {
  const bills = toNumber(plan.planned?.billCommitments);
  const goals = toNumber(plan.planned?.activeGoalContribution);
  const debts = toNumber(plan.planned?.debtRepayments);
  const income = toNumber(plan.planned?.expectedIncome);

  const total = bills + goals + debts;
  if (total <= 0) return null;

  const percentage = income > 0 ? formatPercentage((total / income) * 100) : 0;

  return createInsight({
    code: "FIXED_MONTHLY_COMMITMENTS",
    type: "FINANCIAL_PLAN",
    severity: percentage >= 60 ? "WARNING" : "INFO",
    title: "Part of your income is committed before flexible spending",
    message:
      `Bills, savings goals and debt repayments ` +
      `require R${formatMoney(total)}, equal to ` +
      `${percentage}% of expected income.`,
    value: formatMoney(total),
    percentage,
  });
};

const buildActualPositionInsight = (plan) => {
  const position = toNumber(plan.actual?.cashRemainingAfterPlannedCommitments);

  if (position < 0) {
    return createInsight({
      code: "NEGATIVE_ACTUAL_POSITION",
      type: "CASH_FLOW",
      severity: "CRITICAL",
      title: "Your current cash position is under pressure",
      message:
        `After current spending and planned commitments, ` +
        `the calculated position is -R${formatMoney(Math.abs(position))}.`,
      value: formatMoney(position),
      action:
        "Review upcoming bills, debt repayments, savings commitments and discretionary spending.",
    });
  }

  return createInsight({
    code: "POSITIVE_ACTUAL_POSITION",
    type: "CASH_FLOW",
    severity: "POSITIVE",
    title: "Your current cash position remains positive",
    message:
      `R${formatMoney(position)} remains after ` +
      `current spending and planned commitments.`,
    value: formatMoney(position),
  });
};

const buildMetrics = (plan) => {
  const actualIncome = toNumber(plan.actual?.actualIncome);
  const actualSpending = toNumber(plan.actual?.actualSpending);
  const unbudgeted = toNumber(plan.budget?.unbudgetedSpending);

  const unbudgetedRate =
    actualSpending > 0
      ? formatPercentage((unbudgeted / actualSpending) * 100)
      : 0;

  const spendingRate =
    actualIncome > 0
      ? formatPercentage((actualSpending / actualIncome) * 100)
      : 0;

  const retentionRate =
    actualIncome > 0
      ? formatPercentage(((actualIncome - actualSpending) / actualIncome) * 100)
      : 0;

  const debtInterest = toNumber(plan.debts?.estimatedMonthlyInterest);
  const expectedIncome = toNumber(plan.planned?.expectedIncome);

  const debtInterestRate =
    expectedIncome > 0
      ? formatPercentage((debtInterest / expectedIncome) * 100)
      : 0;

  return {
    budgetUsage: formatPercentage(plan.budget?.percentageUsed),
    unbudgetedSpending: formatMoney(unbudgeted),
    unbudgetedSpendingRate: unbudgetedRate,
    actualSpendingRate: spendingRate,
    incomeRetentionRate: retentionRate,
    categoryBudgetRate: formatPercentage(plan.percentages?.categoryBudget),
    billCommitmentRate: formatPercentage(plan.percentages?.bills),
    savingsRate: formatPercentage(plan.percentages?.activeGoals),
    debtRepaymentRate: formatPercentage(plan.percentages?.debtRepayments),
    debtInterestRate,
    totalCommitmentRate: formatPercentage(plan.percentages?.totalPlanned),
    bufferRate: formatPercentage(plan.percentages?.buffer),
    remainingBuffer: formatMoney(plan.planned?.remainingBuffer),
    actualPosition: formatMoney(
      plan.actual?.cashRemainingAfterPlannedCommitments,
    ),
  };
};

// Pure builder. Does not load financial data or call repositories.
const buildMonthlyInsightsFromPlan = (plan, year, month) => {
  if (!plan || typeof plan !== "object") {
    throw new TypeError("A Financial Plan is required to build Insights.");
  }

  if (
    plan.period &&
    (Number(plan.period.year) !== Number(year) ||
      Number(plan.period.month) !== Number(month))
  ) {
    throw new Error(
      "The supplied Financial Plan period does not match Insights.",
    );
  }

  const insights = [
    buildPlanStatusInsight(plan),
    ...buildBudgetCategoryInsights(plan),
  ];

  const overallBudgetInsight = buildOverallBudgetInsight(plan);
  if (overallBudgetInsight) insights.push(overallBudgetInsight);

  const budgetRemaining = buildBudgetRemainingInsight(plan);
  if (budgetRemaining) insights.push(budgetRemaining);

  const unbudgeted = buildUnbudgetedSpendingInsight(plan);
  if (unbudgeted) insights.push(unbudgeted);

  const unbudgetedRate = buildUnbudgetedSpendingRateInsight(plan);
  if (unbudgetedRate) insights.push(unbudgetedRate);

  const largestUnbudgeted = buildLargestUnbudgetedCategoryInsight(plan);
  if (largestUnbudgeted) insights.push(largestUnbudgeted);

  const spendingRate = buildActualSpendingRateInsight(plan);
  if (spendingRate) insights.push(spendingRate);

  const retention = buildIncomeRetentionInsight(plan);
  if (retention) insights.push(retention);

  const debtCommitment = buildDebtCommitmentInsight(plan);
  if (debtCommitment) insights.push(debtCommitment);

  insights.push(...buildExtraDebtPaymentInsights(plan));
  insights.push(...buildDebtProgressInsights(plan));

  const debtInterest = buildDebtInterestInsight(plan);
  if (debtInterest) insights.push(debtInterest);

  const goalCommitment = buildGoalCommitmentInsight(plan);
  if (goalCommitment) insights.push(goalCommitment);

  insights.push(...buildGoalProgressInsights(plan));

  const monthlyBills = buildMonthlyBillInsight(plan);
  if (monthlyBills) insights.push(monthlyBills);

  const billBurden = buildBillBurdenInsight(plan);
  if (billBurden) insights.push(billBurden);

  const autoPay = buildAutoPayInsight(plan);
  if (autoPay) insights.push(autoPay);

  const commitmentRate = buildCommitmentRateInsight(plan);
  if (commitmentRate) insights.push(commitmentRate);

  const bufferRate = buildBufferRateInsight(plan);
  if (bufferRate) insights.push(bufferRate);

  const fixedCommitments = buildFixedCommitmentInsight(plan);
  if (fixedCommitments) insights.push(fixedCommitments);

  insights.push(buildActualPositionInsight(plan));

  const validInsights = insights.filter(Boolean);

  validInsights.sort((a, b) => {
    const severityDifference =
      severityPriority[a.severity] - severityPriority[b.severity];

    if (severityDifference !== 0) return severityDifference;

    return a.title.localeCompare(b.title);
  });

  const counts = {
    critical: validInsights.filter((item) => item.severity === "CRITICAL")
      .length,
    warning: validInsights.filter((item) => item.severity === "WARNING").length,
    info: validInsights.filter((item) => item.severity === "INFO").length,
    positive: validInsights.filter((item) => item.severity === "POSITIVE")
      .length,
  };

  return {
    period: { year, month },
    financialStatus: plan.status,
    metrics: buildMetrics(plan),
    insightCount: validInsights.length,
    counts,
    insights: validInsights,
  };
};

// Existing API remains compatible. The fourth argument allows the
// Recommendation orchestrator to reuse an already calculated plan.
const getMonthlyInsights = async (
  workspaceId,
  year,
  month,
  { financialPlan = null } = {},
) => {
  const plan =
    financialPlan ??
    (await financialPlanService.getMonthlyFinancialPlan(
      workspaceId,
      year,
      month,
    ));

  return buildMonthlyInsightsFromPlan(plan, year, month);
};

const insightService = {
  getMonthlyInsights,
  buildMonthlyInsightsFromPlan,
};

export { getMonthlyInsights, buildMonthlyInsightsFromPlan };
export default insightService;
