import suggestionRepository from "./suggestion.repository.js";
import { importResolutionActionPayloadSchema } from "./suggestion.validation.js";
import merchantService from "../../finance/merchants/merchant.service.js";
import categoryService from "../../finance/categories/category.service.js";
import billService from "../../finance/bills/bill.service.js";
import budgetService from "../../finance/budgets/budget.service.js";
import goalService from "../../finance/goals/goal.service.js";
import importBatchService from "../../finance/imports/import.batch.service.js";
import importService from "../../finance/imports/import.service.js";
import financialPlanService from "../../../services/planning/financialPlan.service.js";
import forecastService from "../forecasts/forecast.service.js";

const createError = (message, statusCode = 400) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
};

const isObject = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const parseMoney = (value, fieldName, { allowZero = false } = {}) => {
  const number = Number(value);
  if (!Number.isFinite(number)) {
    throw createError(`${fieldName} must be a valid number.`, 422);
  }
  if (allowZero ? number < 0 : number <= 0) {
    throw createError(
      allowZero
        ? `${fieldName} cannot be negative.`
        : `${fieldName} must be greater than zero.`,
      422,
    );
  }
  return number.toFixed(2);
};

const parseRequiredString = (value, fieldName) => {
  const result = String(value ?? "").trim();
  if (!result) {
    throw createError(`${fieldName} is required.`, 422);
  }
  return result;
};

const parseNullableString = (value) => {
  if (value === null || value === undefined || value === "") {
    return null;
  }
  return String(value).trim();
};

const parseDate = (value, fieldName, { required = true } = {}) => {
  if (value === null || value === undefined || value === "") {
    if (!required) return null;
    throw createError(`${fieldName} is required.`, 422);
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw createError(`${fieldName} is invalid.`, 422);
  }
  return date;
};

const parseCreateBillPayload = (payload) => {
  if (!isObject(payload)) {
    throw createError("Stored Bill action payload is invalid.", 422);
  }

  const name = parseRequiredString(payload.name, "Bill name");
  const expectedAmount = parseMoney(
    payload.expectedAmount,
    "Bill expected amount",
  );
  const amountType = String(payload.amountType ?? "FIXED").toUpperCase();

  if (!["FIXED", "VARIABLE"].includes(amountType)) {
    throw createError("Bill amount type is invalid.", 422);
  }

  const frequency = String(payload.frequency ?? "MONTHLY").toUpperCase();
  if (!["ONCE", "MONTHLY", "QUARTERLY", "YEARLY"].includes(frequency)) {
    throw createError("Bill frequency is invalid.", 422);
  }

  const startDate = parseDate(payload.startDate, "Bill start date");
  const endDate = parseDate(payload.endDate, "Bill end date", {
    required: false,
  });

  if (endDate && endDate < startDate) {
    throw createError("Bill end date cannot be before start date.", 422);
  }

  return {
    name,
    description: parseNullableString(payload.description),
    expectedAmount,
    amountType,
    frequency,
    startDate,
    endDate,
    autoPay: payload.autoPay === true,
    categoryId: parseNullableString(payload.categoryId),
    merchantId: parseNullableString(payload.merchantId),
  };
};

const parseSetCategoryBudgetPayload = (payload) => {
  if (!isObject(payload)) {
    throw createError("Stored Budget action payload is invalid.", 422);
  }

  const year = Number(payload.year);
  const month = Number(payload.month);

  if (!Number.isInteger(year) || year < 2000 || year > 2200) {
    throw createError("Budget year is invalid.", 422);
  }
  if (!Number.isInteger(month) || month < 1 || month > 12) {
    throw createError("Budget month is invalid.", 422);
  }

  const categoryId = parseRequiredString(payload.categoryId, "Category");
  const plannedAmount = parseMoney(payload.plannedAmount, "Budget allocation");

  let expectedCurrentAmount;
  if (
    payload.expectedCurrentAmount !== undefined &&
    payload.expectedCurrentAmount !== null
  ) {
    expectedCurrentAmount = parseMoney(
      payload.expectedCurrentAmount,
      "Expected current allocation",
      { allowZero: true },
    );
  }

  return {
    year,
    month,
    categoryId,
    plannedAmount,
    expectedCurrentAmount,
  };
};

const parseUpdateGoalContributionPayload = (payload) => {
  if (!isObject(payload)) {
    throw createError("Stored Goal action payload is invalid.", 422);
  }

  const goalId = parseRequiredString(payload.goalId, "Goal");
  const plannedMonthlyContribution = parseMoney(
    payload.plannedMonthlyContribution,
    "Goal planned monthly contribution",
    { allowZero: true },
  );

  let expectedCurrentAmount;
  if (
    payload.expectedCurrentAmount !== undefined &&
    payload.expectedCurrentAmount !== null
  ) {
    expectedCurrentAmount = parseMoney(
      payload.expectedCurrentAmount,
      "Expected current Goal contribution",
      { allowZero: true },
    );
  }

  return { goalId, plannedMonthlyContribution, expectedCurrentAmount };
};

const validateCategoryForDirection = (category, direction) => {
  if (!category) return;

  if (
    direction === "OUTFLOW" &&
    !["EXPENSE", "BOTH"].includes(category.categoryType)
  ) {
    throw createError(
      `Category "${category.name}" cannot be used for an outflow transaction.`,
      409,
    );
  }

  if (
    direction === "INFLOW" &&
    !["INCOME", "BOTH"].includes(category.categoryType)
  ) {
    throw createError(
      `Category "${category.name}" cannot be used for an inflow transaction.`,
      409,
    );
  }
};

const getCurrentFinancialPeriod = () => {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Africa/Johannesburg",
    year: "numeric",
    month: "numeric",
  }).formatToParts(new Date());

  return {
    year: Number(parts.find((part) => part.type === "year")?.value),
    month: Number(parts.find((part) => part.type === "month")?.value),
  };
};

const ONGOING_FINANCIAL_ACTIONS = new Set([
  "CREATE_BILL",
  "SET_CATEGORY_BUDGET",
  "UPDATE_GOAL_CONTRIBUTION",
]);

const expireSuggestionSafely = async (workspaceId, suggestionId) => {
  try {
    await suggestionRepository.markExpired(workspaceId, suggestionId);
  } catch (error) {
    console.error("Could not expire stale Suggestion:", error);
  }
};

const validateFinancialActionPeriod = async (workspaceId, suggestion) => {
  if (
    suggestion.surface !== "INSIGHTS_FEED" ||
    !ONGOING_FINANCIAL_ACTIONS.has(suggestion.actionType)
  ) {
    return;
  }

  const period =
    suggestion.actionType === "SET_CATEGORY_BUDGET"
      ? suggestion.actionPayload
      : (suggestion.evidence?.period ?? suggestion.actionPayload?.period);

  const year = Number(period?.year);
  const month = Number(period?.month);

  if (
    !period ||
    !Number.isInteger(year) ||
    !Number.isInteger(month) ||
    month < 1 ||
    month > 12
  ) {
    throw createError(
      "This financial suggestion has no valid reporting period. Refresh suggestions before applying it.",
      409,
    );
  }

  const current = getCurrentFinancialPeriod();
  const targetMonthIndex = year * 12 + month;
  const currentMonthIndex = current.year * 12 + current.month;

  if (targetMonthIndex < currentMonthIndex) {
    await expireSuggestionSafely(workspaceId, suggestion.id);
    throw createError(
      "This financial suggestion belongs to a past month. Review the historical budget, goal or bill manually.",
      409,
    );
  }

  if (targetMonthIndex > currentMonthIndex) {
    throw createError(
      "This financial suggestion is for a future month and cannot be applied yet.",
      409,
    );
  }
};

const validateSuggestionLifetime = async (workspaceId, suggestion) => {
  if (suggestion.status === "EXPIRED") {
    throw createError("This suggestion has expired.", 409);
  }

  if (suggestion.expiresAt && new Date(suggestion.expiresAt) <= new Date()) {
    await suggestionRepository.markExpired(workspaceId, suggestion.id);
    throw createError("This suggestion has expired.", 409);
  }
};

// Recheck financial affordability at execution time.
const validateCurrentAffordability = async (
  workspaceId,
  { currentAmount, proposedAmount, kind },
) => {
  const delta = Number(proposedAmount) - Number(currentAmount);

  if (!Number.isFinite(delta)) {
    throw createError(
      "Invalid recommendation amount. Refresh Suggestions.",
      409,
    );
  }

  if (delta <= 0) return;

  const period = getCurrentFinancialPeriod();
  const [plan, forecast] = await Promise.all([
    financialPlanService.getMonthlyFinancialPlan(
      workspaceId,
      period.year,
      period.month,
    ),
    forecastService.getMonthlyForecast(
      workspaceId,
      period.year,
      period.month,
      new Date(),
    ),
  ]);

  const expectedIncome = Number(plan?.planned?.expectedIncome ?? 0);
  const buffer = Number(plan?.planned?.remainingBuffer ?? 0);
  const status = forecast?.adjustedForecastStatus ?? forecast?.forecastStatus;
  const confidence = forecast?.confidence;
  const forecastPeriodState = forecast?.period?.state;
  const minimumBuffer = expectedIncome * 0.1;

  if (
    plan?.status !== "HEALTHY" ||
    status !== "HEALTHY" ||
    forecastPeriodState !== "CURRENT" ||
    !["MEDIUM", "HIGH"].includes(confidence) ||
    expectedIncome <= 0 ||
    !Number.isFinite(buffer) ||
    buffer - delta < minimumBuffer
  ) {
    throw createError(
      `${kind} recommendation is no longer financially safe. Refresh Suggestions.`,
      409,
    );
  }
};

const getImportContext = async ({ workspaceId, suggestion, actionPayload }) => {
  const importBatchId = actionPayload.importBatchId;
  const importRowId = actionPayload.importRowId;

  if (suggestion.importBatchId && suggestion.importBatchId !== importBatchId) {
    throw createError(
      "Suggestion import batch does not match its stored action.",
      409,
    );
  }

  if (suggestion.importRowId && suggestion.importRowId !== importRowId) {
    throw createError(
      "Suggestion import row does not match its stored action.",
      409,
    );
  }

  const batch = await importBatchService.getBatch(workspaceId, importBatchId);

  if (!batch) {
    throw createError("Import batch not found.", 404);
  }
  if (batch.status === "COMMITTED") {
    throw createError("This import has already been committed.", 409);
  }
  if (batch.status === "FAILED") {
    throw createError("Suggestions cannot be applied to a failed import.", 409);
  }

  const row =
    batch.rows?.find((candidate) => candidate.id === importRowId) ?? null;

  if (!row) {
    throw createError("Import row not found.", 404);
  }

  return { batch, row };
};

const resolveCategoryAction = async ({ workspaceId, row, categoryAction }) => {
  if (!categoryAction || categoryAction.action === "NONE") {
    return { created: false, category: null };
  }

  if (categoryAction.action === "ASSIGN") {
    const category = await categoryService.getCategory(
      workspaceId,
      categoryAction.categoryId,
    );
    if (!category.isActive) {
      throw createError(`Category "${category.name}" is archived.`, 409);
    }
    validateCategoryForDirection(category, row.direction);
    return { created: false, category };
  }

  if (categoryAction.action === "CREATE") {
    const result = await categoryService.resolveCategory(workspaceId, {
      name: categoryAction.name,
      description: categoryAction.description ?? null,
      categoryType: categoryAction.categoryType,
      createIfMissing: true,
    });

    if (!result.category) {
      throw createError("Category could not be resolved.", 409);
    }

    if (result.requiresReactivation) {
      throw createError(
        `Category "${result.category.name}" is archived and requires explicit reactivation.`,
        409,
      );
    }

    validateCategoryForDirection(result.category, row.direction);

    return { created: result.created, category: result.category };
  }

  throw createError("Unsupported category resolution action.", 400);
};

const resolveMerchantAction = async ({
  workspaceId,
  merchantAction,
  resolvedCategory,
}) => {
  if (!merchantAction || merchantAction.action === "NONE") {
    return { created: false, merchant: null };
  }

  if (merchantAction.action === "ASSIGN") {
    const merchant = await merchantService.getMerchant(
      workspaceId,
      merchantAction.merchantId,
    );

    if (!merchant.isActive) {
      throw createError(`Merchant "${merchant.name}" is archived.`, 409);
    }

    return { created: false, merchant };
  }

  if (merchantAction.action === "CREATE") {
    const defaultCategoryId =
      resolvedCategory?.id ?? merchantAction.defaultCategoryId ?? null;

    const result = await merchantService.resolveMerchant(workspaceId, {
      name: merchantAction.name,
      defaultCategoryId,
    });

    if (!result.merchant) {
      throw createError("Merchant could not be resolved.", 409);
    }

    if (!result.merchant.isActive) {
      throw createError(
        `Merchant "${result.merchant.name}" is archived and requires explicit reactivation.`,
        409,
      );
    }

    return { created: result.created, merchant: result.merchant };
  }

  throw createError("Unsupported merchant resolution action.", 400);
};

const validateRowStillApplicable = async ({ workspaceId, suggestion, row }) => {
  if (!row.decision || row.decision === "PENDING") {
    return { recovery: false };
  }

  const marker = `Suggestion:${suggestion.id}`;
  const wasAppliedByThisSuggestion =
    row.decision === "IMPORT" &&
    String(row.decisionNote ?? "").includes(marker);

  if (wasAppliedByThisSuggestion) {
    return { recovery: true };
  }

  await suggestionRepository.markExpired(workspaceId, suggestion.id);

  throw createError(
    "This import row has already been resolved. The suggestion is no longer applicable.",
    409,
  );
};

const applyImportResolution = async ({ workspaceId, suggestion }) => {
  const actionPayload = importResolutionActionPayloadSchema.parse(
    suggestion.actionPayload,
  );

  const { batch, row } = await getImportContext({
    workspaceId,
    suggestion,
    actionPayload,
  });

  const rowState = await validateRowStillApplicable({
    workspaceId,
    suggestion,
    row,
  });

  if (rowState.recovery) {
    const importResult = await importService.saveImportDecisions(
      workspaceId,
      batch.id,
      [
        {
          rowNumber: row.rowNumber,
          action: "IMPORT",
          categoryId: row.decisionCategoryId ?? null,
          merchantName: row.decisionMerchantName ?? null,
          note: row.decisionNote ?? `Suggestion:${suggestion.id}`,
        },
      ],
    );

    const applied = await suggestionRepository.markApplied(
      workspaceId,
      suggestion.id,
      {
        appliedEntityType: "IMPORT_ROW",
        appliedEntityId: row.id,
      },
    );

    return {
      alreadyResolved: true,
      recovered: true,
      suggestion: applied,
      import: importResult,
      row: {
        id: row.id,
        rowNumber: row.rowNumber,
      },
    };
  }

  const categoryResult = await resolveCategoryAction({
    workspaceId,
    row,
    categoryAction: actionPayload.category,
  });

  const category = categoryResult.category;

  if (row.direction === "OUTFLOW" && !category) {
    throw createError(
      "An expense category is required before this outflow can be imported.",
      409,
    );
  }

  const merchantResult = await resolveMerchantAction({
    workspaceId,
    merchantAction: actionPayload.merchant,
    resolvedCategory: category,
  });

  const merchant = merchantResult.merchant;

  const decision = {
    rowNumber: row.rowNumber,
    action: "IMPORT",
    categoryId: category?.id ?? null,
    merchantName: merchant?.name ?? null,
    note: `Suggestion:${suggestion.id}`,
  };

  const importResult = await importService.saveImportDecisions(
    workspaceId,
    batch.id,
    [decision],
  );

  const appliedSuggestion = await suggestionRepository.markApplied(
    workspaceId,
    suggestion.id,
    {
      appliedEntityType: "IMPORT_ROW",
      appliedEntityId: row.id,
    },
  );

  return {
    alreadyResolved: false,
    recovered: false,
    suggestion: appliedSuggestion,
    action: {
      merchant: {
        created: merchantResult.created,
        merchant,
      },
      category: {
        created: categoryResult.created,
        category,
      },
    },
    import: importResult,
    row: {
      id: row.id,
      rowNumber: row.rowNumber,
    },
  };
};

const applyCreateBill = async ({ workspaceId, suggestion }) => {
  const actionPayload = parseCreateBillPayload(suggestion.actionPayload);

  let result;
  try {
    result = await billService.resolveSuggestedBill(workspaceId, actionPayload);
  } catch (error) {
    if (error?.statusCode === 404 || error?.statusCode === 409) {
      await expireSuggestionSafely(workspaceId, suggestion.id);
    }
    throw error;
  }

  if (!result?.bill?.id) {
    throw createError("Bill could not be resolved.", 409);
  }

  const applied = await suggestionRepository.markApplied(
    workspaceId,
    suggestion.id,
    {
      appliedEntityType: "BILL",
      appliedEntityId: result.bill.id,
    },
  );

  return {
    alreadyApplied: false,
    suggestion: applied,
    action: {
      type: "CREATE_BILL",
      created: result.created,
      existing: result.existing,
      bill: result.bill,
    },
  };
};

const applyCategoryBudget = async ({ workspaceId, suggestion }) => {
  const actionPayload = parseSetCategoryBudgetPayload(suggestion.actionPayload);

  let result;
  try {
    if (actionPayload.expectedCurrentAmount === undefined) {
      throw createError(
        "Budget recommendation needs fresh evidence. Refresh Suggestions.",
        409,
      );
    }

    await validateCurrentAffordability(workspaceId, {
      currentAmount: actionPayload.expectedCurrentAmount,
      proposedAmount: actionPayload.plannedAmount,
      kind: "Budget",
    });

    result = await budgetService.setCategoryBudgetAllocation(
      workspaceId,
      actionPayload,
    );
  } catch (error) {
    if (error?.statusCode === 409 || error?.statusCode === 404) {
      await expireSuggestionSafely(workspaceId, suggestion.id);
    }
    throw error;
  }

  if (!result?.budget?.id) {
    throw createError("Budget could not be updated.", 409);
  }

  const applied = await suggestionRepository.markApplied(
    workspaceId,
    suggestion.id,
    {
      appliedEntityType: "BUDGET",
      appliedEntityId: result.budget.id,
    },
  );

  return {
    alreadyApplied: false,
    suggestion: applied,
    action: {
      type: "SET_CATEGORY_BUDGET",
      changed: result.changed,
      createdVersion: result.createdVersion,
      updatedVersion: result.updatedVersion,
      categoryId: result.categoryId,
      previousAmount: result.previousAmount,
      plannedAmount: result.plannedAmount,
      budget: result.budget,
    },
  };
};

const applyGoalContribution = async ({ workspaceId, suggestion }) => {
  const actionPayload = parseUpdateGoalContributionPayload(
    suggestion.actionPayload,
  );

  let result;
  try {
    if (actionPayload.expectedCurrentAmount === undefined) {
      throw createError(
        "Goal recommendation needs fresh evidence. Refresh Suggestions.",
        409,
      );
    }

    await validateCurrentAffordability(workspaceId, {
      currentAmount: actionPayload.expectedCurrentAmount,
      proposedAmount: actionPayload.plannedMonthlyContribution,
      kind: "Goal",
    });

    result = await goalService.setPlannedMonthlyContribution(
      workspaceId,
      actionPayload,
    );
  } catch (error) {
    if (error?.statusCode === 404 || error?.statusCode === 409) {
      await expireSuggestionSafely(workspaceId, suggestion.id);
    }
    throw error;
  }

  if (!result?.goal?.id) {
    throw createError("Goal contribution could not be updated.", 409);
  }

  const applied = await suggestionRepository.markApplied(
    workspaceId,
    suggestion.id,
    {
      appliedEntityType: "GOAL",
      appliedEntityId: result.goal.id,
    },
  );

  return {
    alreadyApplied: false,
    suggestion: applied,
    action: {
      type: "UPDATE_GOAL_CONTRIBUTION",
      changed: result.changed,
      goalId: result.goal.id,
      previousAmount: result.previousAmount ?? null,
      plannedMonthlyContribution:
        result.plannedMonthlyContribution ??
        result.goal.plannedMonthlyContribution,
      goal: result.goal,
    },
  };
};

const NAVIGATION_ACTIONS = {
  OPEN_BUDGET: { destination: "BUDGET" },
  OPEN_BILLS: { destination: "BILLS" },
  OPEN_DEBTS: { destination: "DEBTS" },
  OPEN_COACH: { destination: "COACH" },
  ADD_EXPENSE: { destination: "ADD_EXPENSE" },
};

const applyNavigationAction = ({ suggestion }) => {
  const navigation = NAVIGATION_ACTIONS[suggestion.actionType];

  if (!navigation) {
    throw createError("Navigation action is not supported.", 409);
  }

  return {
    alreadyApplied: false,
    requiresNavigation: true,
    suggestion,
    navigation: {
      actionType: suggestion.actionType,
      destination: navigation.destination,
      payload: suggestion.actionPayload ?? null,
    },
  };
};

const applySuggestion = async (workspaceId, suggestionId) => {
  const suggestion = await suggestionRepository.findById(
    workspaceId,
    suggestionId,
  );

  if (!suggestion) {
    throw createError("Suggestion not found.", 404);
  }

  if (suggestion.status === "APPLIED") {
    return { alreadyApplied: true, suggestion };
  }

  if (suggestion.status === "DISMISSED") {
    throw createError("Dismissed suggestions cannot be applied.", 409);
  }

  if (suggestion.status === "ACCEPTED") {
    throw createError(
      "This recommendation is being processed or requires reconciliation.",
      409,
    );
  }

  if (
    suggestion.status === "SNOOZED" &&
    suggestion.snoozedUntil &&
    new Date(suggestion.snoozedUntil) > new Date()
  ) {
    throw createError("This suggestion is currently snoozed.", 409);
  }

  // Navigation never modifies financial records.
  if (Object.hasOwn(NAVIGATION_ACTIONS, suggestion.actionType)) {
    return applyNavigationAction({ suggestion });
  }

  await validateSuggestionLifetime(workspaceId, suggestion);
  await validateFinancialActionPeriod(workspaceId, suggestion);

  // Validate the stored payload before claiming the suggestion.
  switch (suggestion.actionType) {
    case "RESOLVE_IMPORT_ROW":
      importResolutionActionPayloadSchema.parse(suggestion.actionPayload);
      break;

    case "CREATE_BILL":
      parseCreateBillPayload(suggestion.actionPayload);
      break;

    case "SET_CATEGORY_BUDGET":
      parseSetCategoryBudgetPayload(suggestion.actionPayload);
      break;

    case "UPDATE_GOAL_CONTRIBUTION":
      parseUpdateGoalContributionPayload(suggestion.actionPayload);
      break;

    default:
      throw createError(
        `Suggestion action "${suggestion.actionType}" is not supported yet.`,
        409,
      );
  }

  // Atomic claim prevents two requests from running one action.
  const claimed = await suggestionRepository.claimForExecution(
    workspaceId,
    suggestion.id,
  );

  if (!claimed) {
    const latest = await suggestionRepository.findById(
      workspaceId,
      suggestion.id,
    );

    if (latest?.status === "APPLIED") {
      return { alreadyApplied: true, suggestion: latest };
    }

    throw createError(
      "This recommendation is already being processed or is no longer available.",
      409,
    );
  }

  switch (claimed.actionType) {
    case "RESOLVE_IMPORT_ROW":
      return applyImportResolution({ workspaceId, suggestion: claimed });

    case "CREATE_BILL":
      return applyCreateBill({ workspaceId, suggestion: claimed });

    case "SET_CATEGORY_BUDGET":
      return applyCategoryBudget({ workspaceId, suggestion: claimed });

    case "UPDATE_GOAL_CONTRIBUTION":
      return applyGoalContribution({ workspaceId, suggestion: claimed });

    default:
      throw createError(
        `Suggestion action "${claimed.actionType}" is not supported yet.`,
        409,
      );
  }
};

const dismissSuggestion = async (workspaceId, suggestionId) => {
  const suggestion = await suggestionRepository.findById(
    workspaceId,
    suggestionId,
  );

  if (!suggestion) {
    throw createError("Suggestion not found.", 404);
  }

  if (suggestion.status === "APPLIED") {
    throw createError("An applied suggestion cannot be dismissed.", 409);
  }

  if (suggestion.status === "DISMISSED") {
    return { alreadyDismissed: true, suggestion };
  }

  const dismissed = await suggestionRepository.markDismissed(
    workspaceId,
    suggestionId,
  );

  if (!dismissed) {
    const latest = await suggestionRepository.findById(
      workspaceId,
      suggestionId,
    );

    if (latest?.status === "DISMISSED") {
      return { alreadyDismissed: true, suggestion: latest };
    }

    throw createError(
      "This suggestion is being applied or is no longer available.",
      409,
    );
  }

  return { alreadyDismissed: false, suggestion: dismissed };
};

const suggestionActionService = {
  applySuggestion,
  dismissSuggestion,
};

export { applySuggestion, dismissSuggestion };

export default suggestionActionService;
