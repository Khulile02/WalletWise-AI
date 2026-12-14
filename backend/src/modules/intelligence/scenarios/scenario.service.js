import financialPlanService from "../../../services/planning/financialPlan.service.js";

// NUMBER HELPERS

const toNumber = (value) => {
  const number = Number(value ?? 0);

  return Number.isFinite(number) ? number : 0;
};

const toCents = (value) => {
  return Math.round(toNumber(value) * 100);
};

const formatMoney = (cents) => {
  return (cents / 100).toFixed(2);
};

const formatSignedMoney = (cents) => {
  const amount = cents / 100;

  return amount.toFixed(2);
};

// STATUS

const getPlanStatus = (incomeCents, remainingCents) => {
  if (remainingCents < 0) {
    return "SHORTFALL";
  }

  if (incomeCents <= 0) {
    return "NO_INCOME";
  }

  const bufferPercentage = (remainingCents / incomeCents) * 100;

  if (bufferPercentage < 10) {
    return "TIGHT";
  }

  return "HEALTHY";
};

// RESULT SNAPSHOT

const buildPlanSnapshot = ({
  expectedIncomeCents,
  categoryBudgetCents,
  billCents,
  goalCents,
  debtCents,
}) => {
  const totalPlannedCents =
    categoryBudgetCents + billCents + goalCents + debtCents;

  const rawRemainingCents = expectedIncomeCents - totalPlannedCents;

  const shortfallCents =
    rawRemainingCents < 0 ? Math.abs(rawRemainingCents) : 0;

  const remainingCents = Math.max(rawRemainingCents, 0);

  const status = getPlanStatus(expectedIncomeCents, rawRemainingCents);

  const bufferPercentage =
    expectedIncomeCents > 0 && rawRemainingCents > 0
      ? Number(((rawRemainingCents / expectedIncomeCents) * 100).toFixed(2))
      : 0;

  return {
    status,

    expectedIncome: formatMoney(expectedIncomeCents),

    categoryBudgetTotal: formatMoney(categoryBudgetCents),

    billCommitments: formatMoney(billCents),

    activeGoalContribution: formatMoney(goalCents),

    debtRepayments: formatMoney(debtCents),

    totalPlanned: formatMoney(totalPlannedCents),

    remainingBuffer: formatMoney(remainingCents),

    shortfall: formatMoney(shortfallCents),

    bufferPercentage,
  };
};

// FIND ENTITY

const requireEntity = (collection, id, entityName) => {
  const entity = collection.find((item) => item.id === id);

  if (!entity) {
    const error = new Error(
      `${entityName} is not part of the current monthly financial plan.`,
    );

    error.statusCode = 400;

    throw error;
  }

  return entity;
};

// CATEGORY SCENARIO

const applyCategoryChanges = (plan, changes) => {
  const allocations = (plan.budget?.allocations ?? []).map((allocation) => ({
    ...allocation,
  }));

  const results = [];

  for (const change of changes) {
    const allocation = allocations.find(
      (item) => item.categoryId === change.categoryId,
    );

    if (!allocation) {
      const error = new Error("Category is not part of the current budget.");

      error.statusCode = 400;

      throw error;
    }

    const beforeCents = toCents(allocation.planned);

    const afterCents = toCents(change.plannedAmount);

    allocation.planned = formatMoney(afterCents);

    results.push({
      categoryId: allocation.categoryId,

      category: allocation.category,

      before: formatMoney(beforeCents),

      after: formatMoney(afterCents),

      difference: formatSignedMoney(afterCents - beforeCents),
    });
  }

  const totalCents = allocations.reduce(
    (total, allocation) => total + toCents(allocation.planned),
    0,
  );

  return {
    totalCents,
    changes: results,
  };
};

// GOAL SCENARIO

const applyGoalChanges = (plan, changes) => {
  const goals = (plan.goals?.goals ?? []).map((goal) => ({
    ...goal,
  }));

  const results = [];

  for (const change of changes) {
    const goal = requireEntity(goals, change.goalId, "Goal");

    const beforeActive = goal.isActive !== false;

    const beforeContributionCents = beforeActive
      ? toCents(goal.requiredMonthlyContribution)
      : 0;

    if (change.isActive !== undefined) {
      goal.isActive = change.isActive;
    }

    if (change.monthlyContribution !== undefined) {
      goal.requiredMonthlyContribution = change.monthlyContribution;
    }

    const afterActive = goal.isActive !== false;

    const afterContributionCents = afterActive
      ? toCents(goal.requiredMonthlyContribution)
      : 0;

    results.push({
      goalId: goal.id,

      name: goal.name,

      activeBefore: beforeActive,

      activeAfter: afterActive,

      monthlyBefore: formatMoney(beforeContributionCents),

      monthlyAfter: formatMoney(afterContributionCents),

      difference: formatSignedMoney(
        afterContributionCents - beforeContributionCents,
      ),
    });
  }

  const totalCents = goals.reduce((total, goal) => {
    if (goal.isActive === false) {
      return total;
    }

    return total + toCents(goal.requiredMonthlyContribution);
  }, 0);

  return {
    totalCents,
    goals,
    changes: results,
  };
};

// DEBT SCENARIO

const applyDebtChanges = (plan, changes) => {
  const debts = (plan.debts?.debts ?? []).map((debt) => ({
    ...debt,
  }));

  const results = [];

  for (const change of changes) {
    const debt = requireEntity(debts, change.debtId, "Debt");

    const beforeActive = debt.isActive !== false;

    const beforePaymentCents = beforeActive
      ? toCents(debt.plannedMonthlyPayment)
      : 0;

    if (change.isActive !== undefined) {
      debt.isActive = change.isActive;
    }

    if (change.plannedMonthlyPayment !== undefined) {
      debt.plannedMonthlyPayment = change.plannedMonthlyPayment;
    }

    const afterActive = debt.isActive !== false;

    const afterPaymentCents = afterActive
      ? toCents(debt.plannedMonthlyPayment)
      : 0;

    const balanceCents = toCents(debt.currentBalance);

    const interestCents = toCents(debt.estimatedMonthlyInterest);

    const projectedNextBalanceCents = Math.max(
      balanceCents + interestCents - afterPaymentCents,
      0,
    );

    results.push({
      debtId: debt.id,

      name: debt.name,

      activeBefore: beforeActive,

      activeAfter: afterActive,

      paymentBefore: formatMoney(beforePaymentCents),

      paymentAfter: formatMoney(afterPaymentCents),

      difference: formatSignedMoney(afterPaymentCents - beforePaymentCents),

      currentBalance: formatMoney(balanceCents),

      estimatedMonthlyInterest: formatMoney(interestCents),

      projectedNextBalance: formatMoney(projectedNextBalanceCents),
    });
  }

  const totalCents = debts.reduce((total, debt) => {
    if (debt.isActive === false) {
      return total;
    }

    return total + toCents(debt.plannedMonthlyPayment);
  }, 0);

  return {
    totalCents,
    debts,
    changes: results,
  };
};

// BILL SCENARIO

const applyBillChanges = (plan, changes) => {
  const bills = (plan.bills?.bills ?? []).map((bill) => ({
    ...bill,
  }));

  const results = [];

  for (const change of changes) {
    const bill = requireEntity(bills, change.billId, "Bill");

    const beforeActive = bill.isActive !== false;

    const beforeAmountCents = beforeActive ? toCents(bill.expectedAmount) : 0;

    if (change.isActive !== undefined) {
      bill.isActive = change.isActive;
    }

    if (change.expectedAmount !== undefined) {
      bill.expectedAmount = change.expectedAmount;
    }

    const afterActive = bill.isActive !== false;

    const afterAmountCents = afterActive ? toCents(bill.expectedAmount) : 0;

    results.push({
      billId: bill.id,

      name: bill.name,

      activeBefore: beforeActive,

      activeAfter: afterActive,

      amountBefore: formatMoney(beforeAmountCents),

      amountAfter: formatMoney(afterAmountCents),

      difference: formatSignedMoney(afterAmountCents - beforeAmountCents),
    });
  }

  const totalCents = bills.reduce((total, bill) => {
    if (bill.isActive === false) {
      return total;
    }

    return total + toCents(bill.expectedAmount);
  }, 0);

  return {
    totalCents,
    bills,
    changes: results,
  };
};

// SCENARIO IMPACT

const getScenarioImpact = (baseline, scenario) => {
  const baselineShortfall = toNumber(baseline.shortfall);

  const scenarioShortfall = toNumber(scenario.shortfall);

  const baselineBuffer = toNumber(baseline.remainingBuffer);

  const scenarioBuffer = toNumber(scenario.remainingBuffer);

  if (scenarioShortfall < baselineShortfall) {
    return "IMPROVED";
  }

  if (scenarioShortfall > baselineShortfall) {
    return "WORSE";
  }

  if (scenarioBuffer > baselineBuffer) {
    return "IMPROVED";
  }

  if (scenarioBuffer < baselineBuffer) {
    return "WORSE";
  }

  return "UNCHANGED";
};

// RUN MONTHLY SCENARIO

const runMonthlyScenario = async (workspaceId, scenarioData) => {
  const { year, month, name, changes } = scenarioData;

  // ====================================================
  // GET REAL PLAN
  //
  // Nothing below modifies this plan in the database.
  // ====================================================

  const plan = await financialPlanService.getMonthlyFinancialPlan(
    workspaceId,
    year,
    month,
  );

  // ====================================================
  // BASELINE
  // ====================================================

  const baselineIncomeCents = toCents(plan.planned?.expectedIncome);

  const baselineCategoryCents = toCents(plan.planned?.categoryBudgetTotal);

  const baselineBillsCents = toCents(plan.planned?.billCommitments);

  const baselineGoalsCents = toCents(plan.planned?.activeGoalContribution);

  const baselineDebtsCents = toCents(plan.planned?.debtRepayments);

  const baseline = buildPlanSnapshot({
    expectedIncomeCents: baselineIncomeCents,

    categoryBudgetCents: baselineCategoryCents,

    billCents: baselineBillsCents,

    goalCents: baselineGoalsCents,

    debtCents: baselineDebtsCents,
  });

  // ====================================================
  // INCOME CHANGE
  // ====================================================

  const scenarioIncomeCents =
    changes.expectedIncome !== undefined
      ? toCents(changes.expectedIncome)
      : baselineIncomeCents;

  // ====================================================
  // CATEGORY CHANGES
  // ====================================================

  const categoryResult = applyCategoryChanges(plan, changes.categoryBudgets);

  // ====================================================
  // GOAL CHANGES
  // ====================================================

  const goalResult = applyGoalChanges(plan, changes.goals);

  // ====================================================
  // DEBT CHANGES
  // ====================================================

  const debtResult = applyDebtChanges(plan, changes.debts);

  // ====================================================
  // BILL CHANGES
  // ====================================================

  const billResult = applyBillChanges(plan, changes.bills);

  // ====================================================
  // SCENARIO PLAN
  // ====================================================

  const scenario = buildPlanSnapshot({
    expectedIncomeCents: scenarioIncomeCents,

    categoryBudgetCents: categoryResult.totalCents,

    billCents: billResult.totalCents,

    goalCents: goalResult.totalCents,

    debtCents: debtResult.totalCents,
  });

  // ====================================================
  // DIFFERENCE
  // ====================================================

  const difference = {
    expectedIncome: formatSignedMoney(
      scenarioIncomeCents - baselineIncomeCents,
    ),

    categoryBudget: formatSignedMoney(
      categoryResult.totalCents - baselineCategoryCents,
    ),

    bills: formatSignedMoney(billResult.totalCents - baselineBillsCents),

    goals: formatSignedMoney(goalResult.totalCents - baselineGoalsCents),

    debts: formatSignedMoney(debtResult.totalCents - baselineDebtsCents),

    totalPlanned: formatSignedMoney(
      toCents(scenario.totalPlanned) - toCents(baseline.totalPlanned),
    ),

    remainingBuffer: formatSignedMoney(
      toCents(scenario.remainingBuffer) - toCents(baseline.remainingBuffer),
    ),

    shortfall: formatSignedMoney(
      toCents(scenario.shortfall) - toCents(baseline.shortfall),
    ),
  };

  // ====================================================
  // IMPACT
  // ====================================================

  const impact = getScenarioImpact(baseline, scenario);

  // ====================================================
  // RESPONSE
  // ====================================================

  return {
    name: name ?? "Monthly Financial Scenario",

    period: {
      year,
      month,
    },

    persisted: false,

    message:
      "This scenario is temporary and has not changed your real financial data.",

    impact,

    baseline,

    scenario,

    difference,

    changesApplied: {
      income:
        changes.expectedIncome !== undefined
          ? {
              before: formatMoney(baselineIncomeCents),

              after: formatMoney(scenarioIncomeCents),
            }
          : null,

      categories: categoryResult.changes,

      goals: goalResult.changes,

      debts: debtResult.changes,

      bills: billResult.changes,
    },
  };
};

// EXPORT

const scenarioService = {
  runMonthlyScenario,
};

export default scenarioService;
