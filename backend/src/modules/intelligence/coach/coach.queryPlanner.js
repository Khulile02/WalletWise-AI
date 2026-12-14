// WALLETWISE COACH QUERY PLANNER
//
// Understands the user's financial question BEFORE
// loading large amounts of context.
//
// NO LLM.
// NO financial arithmetic.

// MONTHS

const MONTH_ALIASES = {
  january: 1,
  jan: 1,

  february: 2,
  feb: 2,

  march: 3,
  mar: 3,

  april: 4,
  apr: 4,

  may: 5,

  june: 6,
  jun: 6,

  july: 7,
  jul: 7,

  august: 8,
  aug: 8,

  september: 9,
  sept: 9,
  sep: 9,

  october: 10,
  oct: 10,

  november: 11,
  nov: 11,

  december: 12,
  dec: 12,
};

// NORMALIZE

const normalizeText = (value) => {
  return String(value ?? "")
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
};

// SHIFT MONTH

const shiftMonth = (year, month, difference) => {
  const date = new Date(Date.UTC(year, month - 1 + difference, 1));

  return {
    year: date.getUTCFullYear(),

    month: date.getUTCMonth() + 1,
  };
};

// UNIQUE PERIODS

const uniquePeriods = (periods) => {
  const seen = new Set();

  const result = [];

  for (const period of periods) {
    const key = `${period.year}-${period.month}`;

    if (seen.has(key)) {
      continue;
    }

    seen.add(key);

    result.push(period);
  }

  return result;
};

// PERIOD EXTRACTION

const extractRequestedPeriods = ({ message, fallbackYear, fallbackMonth }) => {
  const source = String(message ?? "");

  const normalized = normalizeText(source);

  const periods = [];

  // ====================================================
  // 2026-10 / 2026/10
  // ====================================================

  for (const match of source.matchAll(/\b(20\d{2})[-/](0?[1-9]|1[0-2])\b/g)) {
    periods.push({
      year: Number(match[1]),

      month: Number(match[2]),
    });
  }

  // ====================================================
  // MONTH NAMES
  // ====================================================

  const monthNames = Object.keys(MONTH_ALIASES)
    .sort((a, b) => b.length - a.length)
    .join("|");

  const monthRegex = new RegExp(
    `\\b(${monthNames})\\b(?:\\s+(20\\d{2}))?`,
    "gi",
  );

  const explicitYear = source.match(/\b(20\d{2})\b/);

  const inferredYear = explicitYear ? Number(explicitYear[1]) : fallbackYear;

  let match;

  while ((match = monthRegex.exec(source)) !== null) {
    const monthName = match[1].toLowerCase();

    periods.push({
      year: match[2] ? Number(match[2]) : inferredYear,

      month: MONTH_ALIASES[monthName],
    });
  }

  // ====================================================
  // RELATIVE MONTH
  // ====================================================

  if (/\b(last|previous)\s+month\b/.test(normalized)) {
    periods.push(shiftMonth(fallbackYear, fallbackMonth, -1));
  }

  if (/\bnext\s+month\b/.test(normalized)) {
    periods.push(shiftMonth(fallbackYear, fallbackMonth, 1));
  }

  return uniquePeriods(periods);
};

// DETAILED RESPONSE

const wantsDetailedResponse = (message) => {
  const text = normalizeText(message);

  return (
    /\bfull\s+(breakdown|analysis|report|review)\b/.test(text) ||
    /\b(detailed|comprehensive|in detail|deep dive|explain everything|full financial analysis)\b/.test(
      text,
    )
  );
};

// TOPICS

const detectTopics = (message) => {
  const text = normalizeText(message);

  const topics = new Set();

  // ====================================================
  // OVERVIEW
  // ====================================================

  if (
    /\bhow am i doing\b|\bfinancial position\b|\bfinancial health\b|\boverview\b|\bfinancial summary\b|\bfull breakdown\b/.test(
      text,
    )
  ) {
    topics.add("OVERVIEW");
  }

  // ====================================================
  // SPENDING
  // ====================================================

  if (/\bspend\b|\bspent\b|\bspending\b|\bexpenses?\b/.test(text)) {
    topics.add("SPENDING");
  }

  // ====================================================
  // INCOME
  // ====================================================

  if (/\bincome\b|\bearned\b|\bearn\b|\bsalary\b/.test(text)) {
    topics.add("INCOME");
  }

  // ====================================================
  // BUDGET
  // ====================================================

  if (
    /\bbudget\b|\bbudgeted\b|\bover budget\b|\bunder budget\b|\boverbudget\b/.test(
      text,
    )
  ) {
    topics.add("BUDGET");
  }

  // ====================================================
  // CATEGORY
  // ====================================================

  if (/\bcategory\b|\bcategories\b/.test(text)) {
    topics.add("CATEGORY");
  }

  // ====================================================
  // MERCHANT
  // ====================================================

  if (
    /\bmerchant\b|\bretailer\b|\bstore\b|\bshop\b/.test(text) ||
    /\b(spend|spent|spending|paid|pay)\b.*\b(at|to)\b/.test(text)
  ) {
    topics.add("MERCHANT");
  }

  // ====================================================
  // TRANSACTIONS
  // ====================================================

  if (
    /\btransaction\b|\btransactions\b|\bpurchases?\b|\bpayment history\b/.test(
      text,
    )
  ) {
    topics.add("TRANSACTIONS");
  }

  // ====================================================
  // BILLS
  // ====================================================

  if (
    /\bbill\b|\bbills\b|\bsubscription\b|\bsubscriptions\b|\bautopay\b|\bdue\b/.test(
      text,
    )
  ) {
    topics.add("BILLS");
  }

  // ====================================================
  // GOALS
  // ====================================================

  if (
    /\bgoal\b|\bgoals\b|\bhouse deposit\b|\bdeposit goal\b|\bsavings goal\b|\btarget\b/.test(
      text,
    )
  ) {
    topics.add("GOALS");
  }

  // ====================================================
  // DEBT
  // ====================================================

  if (
    /\bdebt\b|\bdebts\b|\bloan\b|\bloans\b|\brepayment\b|\binterest\b/.test(
      text,
    )
  ) {
    topics.add("DEBT");
  }

  // ====================================================
  // FORECAST
  // ====================================================

  if (
    /\bforecast\b|\bprojected\b|\bprojection\b|\bmonth end\b|\bend of month\b|\btight\b/.test(
      text,
    )
  ) {
    topics.add("FORECAST");
  }

  // ====================================================
  // INSIGHTS
  // ====================================================

  if (
    /\binsight\b|\binsights\b|\bwarning\b|\bwarnings\b|\bmain issue\b|\bbiggest issue\b/.test(
      text,
    )
  ) {
    topics.add("INSIGHTS");
  }

  // ====================================================
  // EXTERNAL FACTORS
  // ====================================================

  if (
    /\bexternal factor\b|\binflation\b|\bfuel price\b|\bpetrol price\b|\belectricity\b|\bexchange rate\b|\beconomic\b/.test(
      text,
    )
  ) {
    topics.add("EXTERNAL_FACTORS");
  }

  // ====================================================
  // SCENARIO
  // ====================================================

  if (
    /\bscenario\b|\bwhat if\b|\bcan i afford\b|\bif i increase\b|\bif i decrease\b|\bif i change\b/.test(
      text,
    )
  ) {
    topics.add("SCENARIO");
  }

  // ====================================================
  // BALANCE
  // ====================================================

  if (
    /\bbalance\b|\bcash available\b|\bhow much money do i have\b/.test(text)
  ) {
    topics.add("BALANCE");
  }

  // ====================================================
  // ACCOUNTS
  // ====================================================

  if (/\baccount\b|\baccounts\b|\bbank account\b/.test(text)) {
    topics.add("ACCOUNTS");
  }

  // ====================================================
  // HISTORICAL
  // ====================================================

  if (
    /\bwhich month\b|\bcompare\b|\bcompared\b|\btrend\b|\bover time\b|\bspending history\b|\bmonthly history\b/.test(
      text,
    )
  ) {
    topics.add("HISTORICAL");
  }

  if (topics.size === 0) {
    topics.add("GENERAL");
  }

  return [...topics];
};

// CALCULATION DETECTION

const detectCalculations = (message) => {
  const text = normalizeText(message);

  const calculations = new Set();

  // ====================================================
  // DIFFERENCE BETWEEN PERIODS / VALUES
  // ====================================================

  if (/\bhow much more\b|\bhow much less\b|\bdifference\b/.test(text)) {
    calculations.add("DIFFERENCE");
  }

  // ====================================================
  // AVERAGE
  // ====================================================

  if (/\baverage\b|\bon average\b/.test(text)) {
    calculations.add("AVERAGE");
  }

  // ====================================================
  // PERCENTAGE OF TOTAL
  // ====================================================

  if (/\bwhat percentage\b|\bwhat percent\b|\bshare of\b/.test(text)) {
    calculations.add("PERCENT_OF_TOTAL");
  }

  // ====================================================
  // COMBINED TOTAL
  // ====================================================

  if (/\bcombined\b|\btogether\b|\badd together\b|\btotal for\b/.test(text)) {
    calculations.add("COMBINED_TOTAL");
  }

  // ====================================================
  // BUDGET OVERRUN
  //
  // Examples:
  //
  // "How much over budget am I?"
  // "Which categories are over budget and by how much?"
  // "Show my budget overspend."
  // "How far over budget is groceries?"
  // ====================================================

  const mentionsBudgetOverrun =
    /\bover budget\b|\boverbudget\b|\bbudget overrun\b|\bbudget overspend\b|\boverspent\b/.test(
      text,
    );

  const asksAmount =
    /\bhow much\b|\bby how much\b|\bamount\b|\bdifference\b|\boverrun\b|\boverspend\b/.test(
      text,
    );

  if (mentionsBudgetOverrun && asksAmount) {
    calculations.add("BUDGET_OVERRUN");
  }

  // ====================================================
  // "WHICH CATEGORIES ARE OVER BUDGET?"
  //
  // Even without explicit "by how much", we still
  // calculate the category overruns because those are
  // deterministic useful facts.
  // ====================================================

  if (/\b(categories|category)\b/.test(text) && mentionsBudgetOverrun) {
    calculations.add("BUDGET_OVERRUN");
  }

  return [...calculations];
};

// BUILD QUERY PLAN

const buildCoachQueryPlan = ({ message, fallbackYear, fallbackMonth }) => {
  const requestedPeriods = extractRequestedPeriods({
    message,
    fallbackYear,
    fallbackMonth,
  });

  const topics = detectTopics(message);

  const calculations = detectCalculations(message);

  const targetPeriod =
    requestedPeriods.length === 1
      ? requestedPeriods[0]
      : {
          year: fallbackYear,

          month: fallbackMonth,
        };

  return {
    targetPeriod,

    requestedPeriods,

    topics,

    calculations,

    detailedResponse: wantsDetailedResponse(message),

    comparison: requestedPeriods.length > 1 || topics.includes("HISTORICAL"),
  };
};

// ENRICH QUERY PLAN

const enrichQueryPlanWithEntities = (queryPlan, focusEntities) => {
  const topics = new Set(queryPlan.topics);

  if (focusEntities.categories.length > 0) {
    topics.add("CATEGORY");
  }

  if (focusEntities.merchants.length > 0) {
    topics.add("MERCHANT");
  }

  if (focusEntities.bills.length > 0) {
    topics.add("BILLS");
  }

  if (focusEntities.goals.length > 0) {
    topics.add("GOALS");
  }

  if (focusEntities.debts.length > 0) {
    topics.add("DEBT");
  }

  if (focusEntities.accounts.length > 0) {
    topics.add("ACCOUNTS");
  }

  if (topics.size > 1 && topics.has("GENERAL")) {
    topics.delete("GENERAL");
  }

  return {
    ...queryPlan,

    topics: [...topics],

    focusEntities,
  };
};

// EXPORTS

export { buildCoachQueryPlan, enrichQueryPlanWithEntities, normalizeText };

const coachQueryPlanner = {
  buildCoachQueryPlan,
  enrichQueryPlanWithEntities,
  normalizeText,
};

export default coachQueryPlanner;
