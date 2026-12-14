// WALLETWISE COACH SEMANTIC GUARD
//
// Numeric Guard:
// "Is the number verified?"
//
// Semantic Guard:
// "Is the verified fact being described correctly?"

// NORMALIZE

const normalizeText = (value) => {
  return String(value ?? "")
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9.%]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
};

// NUMBER

const normalizeNumber = (value) => {
  if (value === null || value === undefined) {
    return null;
  }

  const cleaned = String(value)
    .replace(/,/g, "")
    .replace(/\s+/g, "")
    .replace(/^r/i, "")
    .replace(/%$/, "")
    .trim();

  if (!/^-?\d+(?:\.\d+)?$/.test(cleaned)) {
    return null;
  }

  const parsed = Number(cleaned);

  return Number.isFinite(parsed) ? parsed : null;
};

// ALMOST EQUAL

const almostEqual = (first, second, tolerance = 0.01) => {
  return Math.abs(Number(first) - Number(second)) <= tolerance;
};

// MONEY FROM TEXT

const extractMoney = (text) => {
  const values = [];

  const regex = /\b(?:ZAR|R)\s*(-?\d+(?:[\s,]\d{3})*(?:\.\d+)?)\b/gi;

  for (const match of String(text ?? "").matchAll(regex)) {
    const value = normalizeNumber(match[1]);

    if (value !== null) {
      values.push(value);
    }
  }

  return values;
};

// PERCENTAGES FROM TEXT

const extractPercentages = (text) => {
  const values = [];

  const regex = /\b(-?\d+(?:\.\d+)?)\s*(?:%|percent(?:age)?)\b/gi;

  for (const match of String(text ?? "").matchAll(regex)) {
    const value = normalizeNumber(match[1]);

    if (value !== null) {
      values.push(value);
    }
  }

  return values;
};

// NUMBER EXISTS

const containsNumber = (values, expected, tolerance = 0.01) => {
  const normalized = normalizeNumber(expected);

  if (normalized === null) {
    return false;
  }

  return values.some((value) => almostEqual(value, normalized, tolerance));
};

// ADD CLAIM

const addClaim = (collection, code, line, reason) => {
  collection.push({
    code,
    line,
    reason,
  });
};

// ITEM REFERENCE

const getReferencedItems = (line, items, topic, context) => {
  const normalizedLine = normalizeText(line);

  const directlyReferenced = (items ?? []).filter(
    (item) => item?.name && normalizedLine.includes(normalizeText(item.name)),
  );

  if (directlyReferenced.length > 0) {
    return directlyReferenced;
  }

  const topics = context?.query?.topics ?? [];

  if (topics.includes(topic) && (items ?? []).length === 1) {
    return [items[0]];
  }

  return [];
};

// BUDGET MEANING

const validateBudgetMeaning = (line, context, unsupported) => {
  const budget = context?.budget;

  if (!budget) {
    return;
  }

  const usage = normalizeNumber(budget.budgetUsagePercentage);

  const totalSpending = normalizeNumber(budget.totalActualSpending);

  const budgetedSpending = normalizeNumber(budget.budgetedSpending);

  if (usage === null || totalSpending === null || budgetedSpending === null) {
    return;
  }

  if (almostEqual(totalSpending, budgetedSpending)) {
    return;
  }

  const percentages = extractPercentages(line);

  const money = extractMoney(line);

  if (
    containsNumber(percentages, usage, 0.25) &&
    containsNumber(money, totalSpending) &&
    /\bbudget\b|\bover budget\b|\bused\b|\busage\b/i.test(line)
  ) {
    addClaim(
      unsupported,
      "BUDGET_USAGE_ATTACHED_TO_TOTAL_SPENDING",
      line,
      "Budget usage applies to budgeted-category spending, not total actual spending.",
    );
  }
};

// USER-ENTERED BALANCE

const validateBalanceMeaning = (line, context, unsupported) => {
  if (context?.remainingBalance?.basis !== "USER_ENTERED") {
    return;
  }

  if (
    /\b(bank confirmed|bank-confirmed|verified bank balance|actual bank balance|guaranteed spendable cash)\b/i.test(
      line,
    )
  ) {
    addClaim(
      unsupported,
      "USER_ENTERED_BALANCE_MISLABELLED",
      line,
      "A USER_ENTERED balance is not bank-confirmed or guaranteed spendable cash.",
    );
  }
};

// COLLECT PLANNING VALUES

const collectPlanningMoneyValues = (value, path = [], collection = []) => {
  if (value === null || value === undefined) {
    return collection;
  }

  if (Array.isArray(value)) {
    value.forEach((item, index) =>
      collectPlanningMoneyValues(item, [...path, String(index)], collection),
    );

    return collection;
  }

  if (typeof value === "object") {
    for (const [key, nestedValue] of Object.entries(value)) {
      collectPlanningMoneyValues(nestedValue, [...path, key], collection);
    }

    return collection;
  }

  const leaf = String(path[path.length - 1] ?? "")
    .replace(/[_\-\s]/g, "")
    .toLowerCase();

  if (
    !(
      leaf.includes("buffer") ||
      leaf.includes("remaining") ||
      leaf.includes("aftercommitments")
    )
  ) {
    return collection;
  }

  const number = normalizeNumber(value);

  if (number !== null) {
    collection.push(number);
  }

  return collection;
};

// PLANNING VALUE CALLED CASH

const validatePlanningCashMeaning = (line, context, unsupported) => {
  if (
    !/\b(cash you have left|cash remaining|cash available|spendable cash|cash left after|discretionary cash)\b/i.test(
      line,
    )
  ) {
    return;
  }

  const lineMoney = extractMoney(line);

  if (lineMoney.length === 0) {
    return;
  }

  const planningValues = [
    ...collectPlanningMoneyValues(context?.financialPlan),

    ...collectPlanningMoneyValues(context?.scenario),

    ...collectPlanningMoneyValues(context?.forecast),
  ];

  const usesPlanningValue = lineMoney.some((money) =>
    planningValues.some((planningValue) =>
      almostEqual(money, planningValue, 1),
    ),
  );

  if (!usesPlanningValue) {
    return;
  }

  const knownBalance = normalizeNumber(context?.remainingBalance?.amount);

  const onlyKnownBalance =
    knownBalance !== null &&
    lineMoney.every((money) => almostEqual(money, knownBalance, 1));

  if (onlyKnownBalance) {
    return;
  }

  addClaim(
    unsupported,
    "PLANNING_VALUE_CALLED_CASH",
    line,
    "A planning, forecast or scenario buffer must not be described as confirmed cash, discretionary cash or spendable bank balance.",
  );
};

// FORECAST GUARANTEE

const validateForecastGuarantee = (line, unsupported) => {
  if (!/\bforecast\b|\bprojected\b|\bprojection\b/i.test(line)) {
    return;
  }

  if (
    /\bguaranteed\b|\bdefinitely\b|\bwill certainly\b|\bcertain to\b/i.test(
      line,
    )
  ) {
    addClaim(
      unsupported,
      "FORECAST_PRESENTED_AS_GUARANTEE",
      line,
      "Forecasts are estimates and cannot be presented as guaranteed outcomes.",
    );
  }
};

// BASE + ADJUSTED RANGE

const validateForecastRange = (line, context, unsupported) => {
  const base = context?.forecast?.baseForecast?.projectedRemaining;

  const adjusted = context?.forecast?.adjustedForecast?.projectedRemaining;

  if (
    base === null ||
    base === undefined ||
    adjusted === null ||
    adjusted === undefined
  ) {
    return;
  }

  const money = extractMoney(line);

  if (!containsNumber(money, base, 1) || !containsNumber(money, adjusted, 1)) {
    return;
  }

  if (/\bbetween\b|\brange\b|\bfrom\b.*\bto\b|[-–—]\s*R/i.test(line)) {
    addClaim(
      unsupported,
      "BASE_AND_ADJUSTED_FORECAST_MERGED",
      line,
      "Base and adjusted forecasts are separate results, not a single forecast range.",
    );
  }
};

// INVENTED FORECAST CHANGE

const validateUncalculatedForecastAdvice = (line, context, unsupported) => {
  if (context?.scenario) {
    return;
  }

  if (!/\bif you\b/i.test(line)) {
    return;
  }

  const predictsBuffer =
    /\bbuffer\b.*\b(will|would)\b.*\b(increase|decrease|rise|fall|improve)\b/i.test(
      line,
    );

  const predictsForecast =
    /\bforecast\b.*\b(will|would)\b.*\b(move|change|improve|become)\b/i.test(
      line,
    );

  if (predictsBuffer || predictsForecast) {
    addClaim(
      unsupported,
      "UNCALCULATED_FORECAST_CHANGE",
      line,
      "A future forecast or buffer change requires a WalletWise scenario or recalculation.",
    );
  }
};

// NET CASH FLOW ≠ SAVINGS

const validateSavingsMeaning = (line, context, unsupported) => {
  if (!/\b(saved|deposited into savings|put into savings)\b/i.test(line)) {
    return;
  }

  const goals = context?.goals?.items ?? [];

  const normalizedLine = normalizeText(line);

  const referencesGoal = goals.some(
    (goal) => goal?.name && normalizedLine.includes(normalizeText(goal.name)),
  );

  if (referencesGoal) {
    return;
  }

  const netValues = (context?.historicalAnalytics?.months ?? [])
    .map((item) => normalizeNumber(item.netCashFlow))
    .filter((item) => item !== null);

  const money = extractMoney(line);

  const usesCashFlow = money.some((amount) =>
    netValues.some((netValue) => almostEqual(amount, netValue, 1)),
  );

  if (usesCashFlow) {
    addClaim(
      unsupported,
      "NET_CASH_FLOW_CALLED_SAVINGS",
      line,
      "Net cash flow is money left after spending, not proof of a savings deposit.",
    );
  }
};

// BILL PAYMENT

const validateBillMeaning = (line, context, unsupported) => {
  if (!/\bpaid\b|\bsettled\b|\bpayment completed\b/i.test(line)) {
    return;
  }

  const bills = context?.bills?.items ?? [];

  const referencedBills = getReferencedItems(line, bills, "BILLS", context);

  for (const bill of referencedBills) {
    if (bill.paymentStatus === "PAID") {
      continue;
    }

    addClaim(
      unsupported,
      "BILL_PAYMENT_NOT_VERIFIED",
      line,
      `${bill.name} is not marked PAID by WalletWise bill matching.`,
    );
  }
};

// AUTOPAY
//
// Slightly relaxed.
//
// We allow cautious inference when:
//
// - AutoPay is configured
// - the bill is matched as PAID
//
// We still block definitive claims that WalletWise
// verified the specific payment method.

const validateBillAutoPayMeaning = (line, context, unsupported) => {
  const normalizedLine = normalizeText(line);

  const mentionsAutomaticPayment =
    /\b(paid automatically|automatically paid|automatic payment|paid through autopay|paid via autopay|autopay payment|processed automatically|processed through autopay|processed via autopay)\b/i.test(
      line,
    );

  if (!mentionsAutomaticPayment) {
    return;
  }

  const bills = context?.bills?.items ?? [];

  const referencedBills = getReferencedItems(line, bills, "BILLS", context);

  if (referencedBills.length === 0) {
    return;
  }

  const allConfiguredForAutoPay = referencedBills.every(
    (bill) => bill.autoPay === true,
  );

  const allMatchedPaid = referencedBills.every(
    (bill) => bill.paymentStatus === "PAID",
  );

  // ====================================================
  // DIRECT CONFIGURATION STATEMENT
  // ====================================================

  if (
    allConfiguredForAutoPay &&
    /\b(configured for autopay|autopay is enabled|autopay enabled|set up for autopay)\b/i.test(
      normalizedLine,
    ) &&
    !/\b(definitely|confirmed|verified|certainly)\b/i.test(normalizedLine)
  ) {
    return;
  }

  // ====================================================
  // CAUTIOUS INFERENCE
  //
  // Allowed examples:
  //
  // "It may have been paid automatically."
  // "It was likely processed through AutoPay."
  // "It could have been processed automatically."
  // ====================================================

  const hasCautiousQualifier =
    /\b(may|might|likely|probably|could|appears|seems|possibly)\b/i.test(
      normalizedLine,
    );

  if (allConfiguredForAutoPay && allMatchedPaid && hasCautiousQualifier) {
    return;
  }

  // ====================================================
  // EXPLICIT UNCERTAINTY
  //
  // Also allow:
  //
  // "WalletWise cannot confirm whether it was paid
  // automatically."
  // ====================================================

  const explicitlyUncertain =
    /\b(cannot confirm|cant confirm|cannot verify|cant verify|not confirmed|not verified|does not confirm|doesnt confirm)\b/i.test(
      normalizedLine,
    );

  if (explicitlyUncertain) {
    return;
  }

  // ====================================================
  // DEFINITIVE CLAIM
  // ====================================================

  addClaim(
    unsupported,
    "AUTOPAY_PAYMENT_METHOD_NOT_VERIFIED",
    line,
    "WalletWise knows whether AutoPay is configured and whether the bill was matched as paid, but it cannot verify that this specific transaction was executed automatically.",
  );
};

// DEBT PAYMENT ACTUAL

const validateDebtPayment = (line, context, unsupported) => {
  if (
    !/\b(already paid|paid this month|repayment was made|payment has been made)\b/i.test(
      line,
    )
  ) {
    return;
  }

  const debts = context?.debts?.items ?? [];

  const referencedDebts = getReferencedItems(line, debts, "DEBT", context);

  for (const debt of referencedDebts) {
    addClaim(
      unsupported,
      "DEBT_PAYMENT_NOT_VERIFIED",
      line,
      `${debt.name} has a planned repayment, but WalletWise debt-payment matching is not implemented.`,
    );
  }
};

// DEBT NON-PAYMENT OVERCLAIM

const validateDebtNonPayment = (line, context, unsupported) => {
  const normalizedLine = normalizeText(line);

  if (
    !/\b(you did not pay|you didnt pay|was not paid|payment was not made|repayment was not made|does not show a recorded payment|no recorded payment exists)\b/i.test(
      normalizedLine,
    )
  ) {
    return;
  }

  const debts = context?.debts?.items ?? [];

  const referencedDebts = getReferencedItems(line, debts, "DEBT", context);

  if (referencedDebts.length === 0) {
    return;
  }

  addClaim(
    unsupported,
    "DEBT_NON_PAYMENT_NOT_PROVEN",
    line,
    "WalletWise can say the debt payment is unconfirmed, but absence of debt-payment matching does not prove payment did not occur.",
  );
};

// DEBT PAYOFF OUTCOME

const validateDebtPayoffOutcome = (line, context, unsupported) => {
  if (
    !/\b(pay off more quickly|pay off faster|paid off sooner|payoff sooner|payoff faster|earlier payoff|fewer months|months sooner|months saved|interest savings?|save interest|saving interest|lower lifetime interest)\b/i.test(
      line,
    )
  ) {
    return;
  }

  const scenario = context?.scenario;

  const debtForecasts = context?.forecast?.debtForecasts ?? [];

  const scenarioResult = scenario?.result ?? {};

  const scenarioDifference = scenario?.difference ?? {};

  const hasExplicitPayoffResult = Boolean(
    scenarioResult?.payoffDate ||
    scenarioResult?.monthsToPayoff ||
    scenarioResult?.monthsSaved ||
    scenarioResult?.interestSaved ||
    scenarioDifference?.monthsToPayoff ||
    scenarioDifference?.monthsSaved ||
    scenarioDifference?.interestSaved ||
    debtForecasts.some(
      (debt) =>
        debt?.payoffDate ||
        debt?.monthsToPayoff ||
        debt?.monthsSaved ||
        debt?.interestSaved,
    ),
  );

  if (hasExplicitPayoffResult) {
    return;
  }

  addClaim(
    unsupported,
    "DEBT_PAYOFF_OUTCOME_NOT_CALCULATED",
    line,
    "WalletWise has not calculated a payoff date, payoff duration, months saved or interest savings for this scenario.",
  );
};

// GOAL STATUS

const validateGoalStatus = (line, context, unsupported) => {
  if (!/\bon track\b|\bon schedule\b|\bprogressing as expected\b/i.test(line)) {
    return;
  }

  const goals = context?.goals?.items ?? [];

  const referencedGoals = getReferencedItems(line, goals, "GOALS", context);

  for (const goal of referencedGoals) {
    if (["ON_TRACK", "AHEAD"].includes(goal.status)) {
      continue;
    }

    addClaim(
      unsupported,
      "GOAL_ON_TRACK_NOT_VERIFIED",
      line,
      "WalletWise has not explicitly classified this goal as ON_TRACK or AHEAD.",
    );
  }
};

// GOAL CONTRIBUTION

const validateGoalContribution = (line, context, unsupported) => {
  if (
    !/\b(already contributed|contributed this month|contribution was made|monthly contribution was paid)\b/i.test(
      line,
    )
  ) {
    return;
  }

  const goals = context?.goals?.items ?? [];

  const referencedGoals = getReferencedItems(line, goals, "GOALS", context);

  if (referencedGoals.length > 0) {
    addClaim(
      unsupported,
      "GOAL_CONTRIBUTION_NOT_VERIFIED",
      line,
      "A required contribution is planned and does not prove the contribution occurred.",
    );
  }
};

// GOAL FORECAST TIMING

const validateGoalForecastTiming = (line, context, unsupported) => {
  if (!/\bnext month\b|\bend of the next month\b/i.test(line)) {
    return;
  }

  const forecasts = context?.forecast?.goalForecasts ?? [];

  if (forecasts.length === 0) {
    return;
  }

  const money = extractMoney(line);

  const percentages = extractPercentages(line);

  const usesProjectedGoalValue = forecasts.some(
    (forecast) =>
      containsNumber(money, forecast.projectedAfterContribution, 1) ||
      containsNumber(percentages, forecast.projectedProgressPercentage, 0.25),
  );

  if (!usesProjectedGoalValue) {
    return;
  }

  addClaim(
    unsupported,
    "GOAL_FORECAST_TIMING_NOT_VERIFIED",
    line,
    "Projected-after-contribution does not automatically mean next month.",
  );
};

// SCENARIO MEANING

const validateScenarioMeaning = (line, context, unsupported) => {
  if (
    !context?.scenario &&
    /\b(the scenario shows|scenario result|walletwise scenario shows)\b/i.test(
      line,
    )
  ) {
    addClaim(
      unsupported,
      "SCENARIO_NOT_AVAILABLE",
      line,
      "No WalletWise-calculated scenario result is available.",
    );

    return;
  }

  if (
    context?.scenario?.impact === "WORSE" &&
    /\b(bad decision|you should not|definitely avoid|unaffordable)\b/i.test(
      line,
    )
  ) {
    addClaim(
      unsupported,
      "SCENARIO_WORSE_OVERINTERPRETED",
      line,
      "WORSE refers to the calculated planning buffer or shortfall, not automatically to whether the decision itself is bad.",
    );
  }
};

// SCENARIO FORECAST STATUS

const validateScenarioForecastStatus = (line, context, unsupported) => {
  if (!context?.scenario) {
    return;
  }

  if (!/\bforecast(?:\s+status)?\b/i.test(line)) {
    return;
  }

  const baselineForecastStatus = context?.scenario?.baseline?.forecastStatus;

  const resultForecastStatus = context?.scenario?.result?.forecastStatus;

  if (baselineForecastStatus || resultForecastStatus) {
    return;
  }

  const claimsForecastResult =
    /\b(remains?|stays?|changes?|becomes?|moves?|improves?|worsens?|still)\b/i.test(
      line,
    );

  if (!claimsForecastResult) {
    return;
  }

  addClaim(
    unsupported,
    "SCENARIO_FORECAST_STATUS_NOT_CALCULATED",
    line,
    "The Scenario did not calculate a forecast-status result. Financial-plan status and Forecast status must remain separate.",
  );
};

// INTERNAL FIELD NAMES

const validateInternalFieldNames = (line, unsupported) => {
  const hasKnownInternalField =
    /\b(paymentStatus|plannedMonthlyPayment|currentAmount|requiredMonthlyContribution|projectedAfterContribution|projectedProgressPercentage|forecastStatus|adjustedProjectedAmount|baseProjectedAmount|spentSoFarAmount|projectedOverspendAmount|projectedRemainingAmount|totalPlannedMonthlyPayment)\b/.test(
      line,
    );

  const hasBooleanAssignment = /\bAutoPay\s*=\s*(?:true|false)\b/i.test(line);

  if (!hasKnownInternalField && !hasBooleanAssignment) {
    return;
  }

  addClaim(
    unsupported,
    "INTERNAL_FIELD_NAME_EXPOSED",
    line,
    "Internal WalletWise property names should be translated into normal user-facing language.",
  );
};

// INTERNAL CALCULATION CODES

const validateInternalCalculationCodes = (line, unsupported) => {
  if (
    /\b(MONTHLY_AVERAGE|MONTHLY_DIFFERENCE|BUDGET_OVERRUN|MERCHANT_SHARE_OF_SPENDING|CATEGORY_SHARE_OF_SPENDING|COMBINED_CATEGORY_SPENDING|COMBINED_MERCHANT_SPENDING)\b/.test(
      line,
    )
  ) {
    addClaim(
      unsupported,
      "INTERNAL_CALCULATION_CODE_EXPOSED",
      line,
      "Internal WalletWise calculation codes should not be shown to the user.",
    );
  }
};

// UNIQUE

const uniqueClaims = (claims) => {
  const result = [];

  const seen = new Set();

  for (const claim of claims) {
    const key = `${claim.code}:${claim.line}`;

    if (seen.has(key)) {
      continue;
    }

    seen.add(key);

    result.push(claim);
  }

  return result;
};

// GET UNSUPPORTED CLAIMS

export const getUnsupportedSemanticClaims = (answer, context) => {
  const unsupported = [];

  const lines = String(answer ?? "").split(/\r?\n/);

  for (const rawLine of lines) {
    const line = rawLine.trim();

    if (!line) {
      continue;
    }

    validateBudgetMeaning(line, context, unsupported);

    validateBalanceMeaning(line, context, unsupported);

    validatePlanningCashMeaning(line, context, unsupported);

    validateForecastGuarantee(line, unsupported);

    validateForecastRange(line, context, unsupported);

    validateUncalculatedForecastAdvice(line, context, unsupported);

    validateSavingsMeaning(line, context, unsupported);

    validateBillMeaning(line, context, unsupported);

    validateBillAutoPayMeaning(line, context, unsupported);

    validateDebtPayment(line, context, unsupported);

    validateDebtNonPayment(line, context, unsupported);

    validateDebtPayoffOutcome(line, context, unsupported);

    validateGoalStatus(line, context, unsupported);

    validateGoalContribution(line, context, unsupported);

    validateGoalForecastTiming(line, context, unsupported);

    validateScenarioMeaning(line, context, unsupported);

    validateScenarioForecastStatus(line, context, unsupported);

    validateInternalFieldNames(line, unsupported);

    validateInternalCalculationCodes(line, unsupported);
  }

  return uniqueClaims(unsupported);
};

// VALIDATE

export const validateSemanticClaims = (answer, context) => {
  const unsupported = getUnsupportedSemanticClaims(answer, context);

  return {
    valid: unsupported.length === 0,

    unsupported,
  };
};

// EXPORT

const semanticGuard = {
  validateSemanticClaims,
  getUnsupportedSemanticClaims,
};

export default semanticGuard;
