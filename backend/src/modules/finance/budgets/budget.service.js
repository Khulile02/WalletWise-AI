import budgetRepository from "./budget.repository.js";

// MONEY IN INTEGER CENTS (NO FLOATING-POINT SUMS)

const toCents = (value) => {
  const raw = String(value ?? "0").trim();
  const match = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(raw);

  if (!match) {
    const error = new Error("Invalid monetary amount (maximum two decimals).");
    error.statusCode = 422;
    throw error;
  }

  const [, sign, whole, fraction = ""] = match;
  const absolute = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));

  if (!Number.isSafeInteger(absolute)) {
    const error = new Error("Monetary amount is too large.");
    error.statusCode = 422;
    throw error;
  }

  return sign === "-" ? -absolute : absolute;
};

const formatMoney = (cents) => (cents / 100).toFixed(2);
const percentOf = (used, limit) =>
  limit > 0 ? Number(((used / limit) * 100).toFixed(2)) : 0;

const fail = (message, statusCode = 422) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  throw error;
};

// VALIDATIONS

const validatePeriod = (year, month) => {
  const y = Number(year);
  const m = Number(month);
  if (!Number.isInteger(y) || y < 2000 || y > 2100) {
    fail("Invalid budget year.");
  }
  if (!Number.isInteger(m) || m < 1 || m > 12) {
    fail("Invalid budget month.");
  }
  return { year: y, month: m };
};

const validateCategories = async (workspaceId, allocations) => {
  const ids = allocations.map((item) => item.categoryId);

  if (new Set(ids).size !== ids.length) {
    fail("The same category cannot appear more than once in a budget.");
  }

  const categories = await budgetRepository.findCategoriesByIds(
    workspaceId,
    ids,
  );

  if (categories.length !== ids.length) {
    fail("One or more active categories were not found.", 404);
  }

  const incomeOnly = categories.find((item) => item.categoryType === "INCOME");
  if (incomeOnly) {
    fail(
      `${incomeOnly.name} is an income category, not a spending category.`,
      400,
    );
  }

  return categories;
};

const validateAllocationLimit = (monthlyLimit, allocations) => {
  if (monthlyLimit === null || monthlyLimit === undefined) {
    fail("Set an overall monthly budget before changing category allocations.");
  }

  const limitCents = toCents(monthlyLimit);
  if (limitCents <= 0)
    fail("Overall monthly budget must be greater than zero.");

  let allocatedCents = 0;
  for (const item of allocations) {
    const amountCents = toCents(item.plannedAmount);
    if (amountCents <= 0) {
      fail("Each category allocation must be greater than zero.");
    }
    allocatedCents += amountCents;
    if (!Number.isSafeInteger(allocatedCents)) {
      fail("Total allocated amount is too large.");
    }
  }

  if (allocatedCents > limitCents) {
    fail(
      `Category allocations total R${formatMoney(allocatedCents)}, ` +
        `which exceeds the overall monthly budget of R${formatMoney(limitCents)} ` +
        `by R${formatMoney(allocatedCents - limitCents)}.`,
    );
  }

  return { limitCents, allocatedCents };
};

const getUsageStatus = (percentage) => {
  if (percentage > 100) return "OVER_BUDGET";
  if (percentage >= 80) return "NEAR_LIMIT";
  return "ON_TRACK";
};

const getMonthBounds = (year, month) => ({
  startDate: new Date(Date.UTC(year, month - 1, 1)),
  endDate: new Date(Date.UTC(year, month, 1)),
});

const getLimitCents = (budget) =>
  budget.monthlyLimit == null ? null : toCents(budget.monthlyLimit);

// MAP BUDGET VERSION (HISTORY LIST)

const mapBudgetVersion = (budget) => {
  const allocations = budget.allocations
    .map((item) => ({
      id: item.id,
      categoryId: item.categoryId,
      category: item.category.name,
      plannedAmount: item.plannedAmount.toString(),
    }))
    .sort((a, b) => a.category.localeCompare(b.category));

  const allocatedCents = budget.allocations.reduce(
    (sum, item) => sum + toCents(item.plannedAmount),
    0,
  );
  const incomeCents = toCents(budget.expectedIncome);
  const limitCents = getLimitCents(budget);

  return {
    id: budget.id,
    effectiveFrom: { year: budget.year, month: budget.month },
    expectedIncome: formatMoney(incomeCents),
    monthlyLimit: limitCents === null ? null : formatMoney(limitCents),
    plannedCategoryTotal: formatMoney(allocatedCents),
    availableToAllocate:
      limitCents === null ? null : formatMoney(limitCents - allocatedCents),
    unallocatedIncomeBeforeGoals: formatMoney(incomeCents - allocatedCents),
    allocations,
    createdAt: budget.createdAt,
    updatedAt: budget.updatedAt,
  };
};

// BUILD STATUS FOR THE REQUESTED MONTH

const buildBudgetStatus = async (workspaceId, budget, year, month) => {
  const { startDate, endDate } = getMonthBounds(year, month);
  const transactions = await budgetRepository.findMonthlyTransactions(
    workspaceId,
    startDate,
    endDate,
  );

  let actualIncomeCents = 0;
  let actualSpendingCents = 0;
  const spendingByCategory = new Map();

  for (const transaction of transactions) {
    const amountCents = Math.abs(toCents(transaction.amount));

    if (transaction.direction === "INFLOW") {
      actualIncomeCents += amountCents;
      continue;
    }
    if (transaction.direction !== "OUTFLOW") continue;

    actualSpendingCents += amountCents;
    const key = transaction.categoryId ?? "uncategorized";
    const current = spendingByCategory.get(key) ?? {
      categoryId: transaction.categoryId,
      category: transaction.category?.name ?? "Uncategorized",
      amountCents: 0,
    };
    current.amountCents += amountCents;
    spendingByCategory.set(key, current);
  }

  let plannedTotalCents = 0;
  let budgetedSpendingCents = 0;
  const budgetedCategoryIds = new Set(
    budget.allocations.map((item) => item.categoryId),
  );

  const allocations = budget.allocations
    .map((item) => {
      const plannedCents = toCents(item.plannedAmount);
      const spentCents =
        spendingByCategory.get(item.categoryId)?.amountCents ?? 0;
      plannedTotalCents += plannedCents;
      budgetedSpendingCents += spentCents;
      const percentageUsed = percentOf(spentCents, plannedCents);

      return {
        allocationId: item.id,
        categoryId: item.categoryId,
        category: item.category.name,
        planned: formatMoney(plannedCents),
        spent: formatMoney(spentCents),
        remaining: formatMoney(plannedCents - spentCents),
        percentageUsed,
        status: getUsageStatus(percentageUsed),
      };
    })
    .sort((a, b) => a.category.localeCompare(b.category));

  const unbudgetedCategories = [...spendingByCategory.values()]
    .filter((item) => !budgetedCategoryIds.has(item.categoryId))
    .map((item) => ({
      categoryId: item.categoryId,
      category: item.category,
      spent: formatMoney(item.amountCents),
    }))
    .sort((a, b) => Number(b.spent) - Number(a.spent));

  const incomeCents = toCents(budget.expectedIncome);
  const limitCents = getLimitCents(budget);
  const overallPercentageUsed =
    limitCents !== null ? percentOf(actualSpendingCents, limitCents) : null;
  const categoryPercentageUsed = percentOf(
    budgetedSpendingCents,
    plannedTotalCents,
  );

  return {
    id: budget.id,
    period: { year, month },
    effectiveFrom: { year: budget.year, month: budget.month },
    inherited: budget.year !== year || budget.month !== month,

    expectedIncome: formatMoney(incomeCents),
    actualIncome: formatMoney(actualIncomeCents),
    monthlyLimit: limitCents === null ? null : formatMoney(limitCents),
    plannedCategoryTotal: formatMoney(plannedTotalCents),
    availableToAllocate:
      limitCents === null ? null : formatMoney(limitCents - plannedTotalCents),
    budgetedSpending: formatMoney(budgetedSpendingCents),
    actualSpending: formatMoney(actualSpendingCents),
    unbudgetedSpending: formatMoney(
      actualSpendingCents - budgetedSpendingCents,
    ),
    remainingCategoryBudget: formatMoney(
      plannedTotalCents - budgetedSpendingCents,
    ),
    remainingOverallBudget:
      limitCents === null
        ? null
        : formatMoney(limitCents - actualSpendingCents),
    unallocatedIncomeBeforeGoals: formatMoney(incomeCents - plannedTotalCents),
    actualCashRemaining: formatMoney(actualIncomeCents - actualSpendingCents),
    percentageUsed: overallPercentageUsed,
    categoryPercentageUsed,
    status:
      overallPercentageUsed === null
        ? "NOT_CONFIGURED"
        : getUsageStatus(overallPercentageUsed),
    allocations,
    unbudgetedCategories,
    createdAt: budget.createdAt,
    updatedAt: budget.updatedAt,
  };
};

// CREATE A NEW EFFECTIVE-FROM VERSION

const createBudget = async (workspaceId, budgetData) => {
  const { year, month } = validatePeriod(budgetData.year, budgetData.month);

  const existing = await budgetRepository.findExactPeriod(
    workspaceId,
    year,
    month,
  );
  if (existing) {
    fail("A budget version already starts in this month.", 409);
  }

  await validateCategories(workspaceId, budgetData.allocations);
  validateAllocationLimit(budgetData.monthlyLimit, budgetData.allocations);

  const saved = await budgetRepository.create(workspaceId, {
    ...budgetData,
    year,
    month,
  });
  return buildBudgetStatus(workspaceId, saved, year, month);
};

// READ VERSIONS / MONTH

const getBudgets = async (workspaceId) => {
  const budgets = await budgetRepository.findAll(workspaceId);
  return budgets.map(mapBudgetVersion);
};

const getBudget = async (workspaceId, budgetId) => {
  const budget = await budgetRepository.findById(workspaceId, budgetId);
  if (!budget) fail("Budget not found.", 404);
  return buildBudgetStatus(workspaceId, budget, budget.year, budget.month);
};

const getBudgetByPeriod = async (workspaceId, year, month) => {
  const period = validatePeriod(year, month);
  const budget = await budgetRepository.findByPeriod(
    workspaceId,
    period.year,
    period.month,
  );
  if (!budget) {
    fail(
      "No budget has been created for this month or any earlier month.",
      404,
    );
  }
  return buildBudgetStatus(workspaceId, budget, period.year, period.month);
};

// CORRECT AN EXISTING VERSION

const updateBudget = async (workspaceId, budgetId, budgetData) => {
  const existing = await budgetRepository.findById(workspaceId, budgetId);
  if (!existing) fail("Budget not found.", 404);

  const allocations =
    budgetData.allocations ??
    existing.allocations.map((item) => ({
      categoryId: item.categoryId,
      plannedAmount: item.plannedAmount.toString(),
    }));
  const limit = budgetData.monthlyLimit ?? existing.monthlyLimit;

  await validateCategories(workspaceId, allocations);
  validateAllocationLimit(limit, allocations);

  const updated = await budgetRepository.update(
    workspaceId,
    budgetId,
    budgetData,
  );
  return buildBudgetStatus(workspaceId, updated, updated.year, updated.month);
};

// AI SUGGESTIONS: SET ONE CATEGORY ALLOCATION
// Preserve inherited version, limit and all other amounts.

const setCategoryBudgetAllocation = async (
  workspaceId,
  {
    year,
    month,
    categoryId,
    plannedAmount,
    expectedCurrentAmount = undefined,
  } = {},
) => {
  const period = validatePeriod(year, month);
  if (!categoryId) fail("Category is required.");

  const newAmountCents = toCents(plannedAmount);
  if (newAmountCents <= 0) {
    fail("Budget allocation must be greater than zero.");
  }

  await validateCategories(workspaceId, [
    {
      categoryId,
      plannedAmount: formatMoney(newAmountCents),
    },
  ]);

  const current = await getBudgetByPeriod(
    workspaceId,
    period.year,
    period.month,
  );

  const existingAllocation = current.allocations.find(
    (item) => item.categoryId === categoryId,
  );
  const previousCents = existingAllocation
    ? toCents(existingAllocation.planned)
    : 0;

  if (
    expectedCurrentAmount !== undefined &&
    toCents(expectedCurrentAmount) !== previousCents
  ) {
    fail(
      "This budget suggestion is stale; the category amount has changed.",
      409,
    );
  }

  if (previousCents === newAmountCents) {
    return {
      changed: false,
      createdVersion: false,
      updatedVersion: false,
      categoryId,
      previousAmount: formatMoney(previousCents),
      plannedAmount: formatMoney(newAmountCents),
      budget: current,
    };
  }

  const allocations = current.allocations.map((item) => ({
    categoryId: item.categoryId,
    plannedAmount: item.planned,
  }));

  const index = allocations.findIndex((item) => item.categoryId === categoryId);
  const replacement = {
    categoryId,
    plannedAmount: formatMoney(newAmountCents),
  };

  if (index >= 0) allocations[index] = replacement;
  else allocations.push(replacement);

  await validateCategories(workspaceId, allocations);
  validateAllocationLimit(current.monthlyLimit, allocations);

  // Inherited: create a fresh effective-from version so history is preserved.
  const budget = current.inherited
    ? await createBudget(workspaceId, {
        year: period.year,
        month: period.month,
        expectedIncome: current.expectedIncome,
        monthlyLimit: current.monthlyLimit,
        allocations,
      })
    : await updateBudget(workspaceId, current.id, { allocations });

  return {
    changed: true,
    createdVersion: current.inherited,
    updatedVersion: !current.inherited,
    categoryId,
    previousAmount: formatMoney(previousCents),
    plannedAmount: formatMoney(newAmountCents),
    budget,
  };
};

// DELETE VERSION

const deleteBudget = async (workspaceId, budgetId) => {
  const deleted = await budgetRepository.delete(workspaceId, budgetId);
  if (!deleted) fail("Budget not found.", 404);
  return { id: deleted.id };
};

const budgetService = {
  createBudget,
  getBudgets,
  getBudget,
  getBudgetByPeriod,
  updateBudget,
  setCategoryBudgetAllocation,
  deleteBudget,
};

export default budgetService;
