import goalRepository from "./goal.repository.js";

// MONEY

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

// ERROR

const createError = (message, statusCode = 400) => {
  const error = new Error(message);

  error.statusCode = statusCode;

  return error;
};

// MONTHS REMAINING

const calculateMonthsRemaining = (targetDate, referenceDate = new Date()) => {
  const now = new Date(referenceDate);

  const target = new Date(targetDate);

  const years = target.getUTCFullYear() - now.getUTCFullYear();

  const months = target.getUTCMonth() - now.getUTCMonth();

  const totalMonths = years * 12 + months + 1;

  return Math.max(totalMonths, 0);
};

// GOAL STATUS

const getGoalStatus = ({
  currentAmountCents,
  targetAmountCents,
  monthsRemaining,
}) => {
  if (currentAmountCents >= targetAmountCents) {
    return "COMPLETED";
  }

  if (monthsRemaining <= 0) {
    return "PAST_DUE";
  }

  return "IN_PROGRESS";
};

// CONTRIBUTION STATUS

const getContributionStatus = ({
  goalStatus,
  requiredMonthlyCents,
  plannedMonthlyCents,
  hasExplicitPlan,
}) => {
  if (goalStatus === "COMPLETED") {
    return "COMPLETED";
  }

  if (goalStatus === "PAST_DUE") {
    return "PAST_DUE";
  }

  if (!hasExplicitPlan) {
    return "AUTO_REQUIRED";
  }

  if (plannedMonthlyCents < requiredMonthlyCents) {
    return "BELOW_REQUIRED";
  }

  if (plannedMonthlyCents > requiredMonthlyCents) {
    return "ABOVE_REQUIRED";
  }

  return "ON_TRACK";
};

// MAP GOAL
//
// requiredMonthlyContribution
// = mathematical amount required to hit target.
//
// plannedMonthlyContribution
// = amount the user explicitly intends to contribute.
//
// effectiveMonthlyContribution
// = what Financial Plan should reserve.
//
// If no explicit plan exists, WalletWise falls back to
// the mathematically required contribution.

const mapGoal = (goal) => {
  const targetAmountCents = toCents(goal.targetAmount);

  const currentAmountCents = toCents(goal.currentAmount);

  const remainingAmountCents = Math.max(
    targetAmountCents - currentAmountCents,
    0,
  );

  const monthsRemaining = calculateMonthsRemaining(goal.targetDate);

  const requiredMonthlyCents =
    monthsRemaining > 0
      ? Math.ceil(remainingAmountCents / monthsRemaining)
      : remainingAmountCents;

  const hasExplicitPlan =
    goal.plannedMonthlyContribution !== null &&
    goal.plannedMonthlyContribution !== undefined;

  const plannedMonthlyCents = hasExplicitPlan
    ? toCents(goal.plannedMonthlyContribution)
    : null;

  const effectiveMonthlyCents = hasExplicitPlan
    ? plannedMonthlyCents
    : requiredMonthlyCents;

  const progressPercentage =
    targetAmountCents > 0
      ? Math.min(
          Number(((currentAmountCents / targetAmountCents) * 100).toFixed(2)),
          100,
        )
      : 0;

  const status = getGoalStatus({
    currentAmountCents,
    targetAmountCents,
    monthsRemaining,
  });

  return {
    id: goal.id,

    name: goal.name,

    description: goal.description,

    targetAmount: formatMoney(targetAmountCents),

    currentAmount: formatMoney(currentAmountCents),

    remainingAmount: formatMoney(remainingAmountCents),

    targetDate: goal.targetDate,

    monthsRemaining,

    requiredMonthlyContribution: formatMoney(requiredMonthlyCents),

    plannedMonthlyContribution: hasExplicitPlan
      ? formatMoney(plannedMonthlyCents)
      : null,

    effectiveMonthlyContribution: formatMoney(effectiveMonthlyCents),

    contributionStatus: getContributionStatus({
      goalStatus: status,

      requiredMonthlyCents,

      plannedMonthlyCents: plannedMonthlyCents ?? requiredMonthlyCents,

      hasExplicitPlan,
    }),

    progressPercentage,

    priority: goal.priority,

    isActive: goal.isActive,

    status,

    createdAt: goal.createdAt,

    updatedAt: goal.updatedAt,
  };
};

// VALIDATE PLANNED CONTRIBUTION

const validatePlannedContribution = ({ value, remainingAmountCents }) => {
  if (value === null || value === undefined) {
    return null;
  }

  const cents = toCents(value);

  if (cents < 0) {
    throw createError("Planned monthly contribution cannot be negative.", 400);
  }

  if (cents > remainingAmountCents) {
    throw createError(
      "Planned monthly contribution cannot be greater than the remaining goal amount.",
      400,
    );
  }

  return cents;
};

// CREATE GOAL

const createGoal = async (workspaceId, goalData) => {
  if (goalData.targetDate <= new Date()) {
    throw createError("Target date must be in the future.", 400);
  }

  const targetCents = toCents(goalData.targetAmount);

  const currentCents = toCents(goalData.currentAmount ?? 0);

  if (currentCents > targetCents) {
    throw createError(
      "Current amount cannot be greater than target amount.",
      400,
    );
  }

  validatePlannedContribution({
    value: goalData.plannedMonthlyContribution,

    remainingAmountCents: Math.max(targetCents - currentCents, 0),
  });

  const goal = await goalRepository.create(workspaceId, goalData);

  return mapGoal(goal);
};

// GET ALL GOALS

const getGoals = async (workspaceId) => {
  const goals = await goalRepository.findAll(workspaceId);

  return goals.map(mapGoal);
};

// GET ACTIVE GOALS

const getActiveGoals = async (workspaceId) => {
  const goals = await goalRepository.findActive(workspaceId);

  return goals.map(mapGoal);
};

// GET ONE GOAL

const getGoal = async (workspaceId, goalId) => {
  const goal = await goalRepository.findById(workspaceId, goalId);

  if (!goal) {
    throw createError("Goal not found.", 404);
  }

  return mapGoal(goal);
};

// UPDATE GOAL

const updateGoal = async (workspaceId, goalId, goalData) => {
  const existingGoal = await goalRepository.findById(workspaceId, goalId);

  if (!existingGoal) {
    throw createError("Goal not found.", 404);
  }

  const targetAmount =
    goalData.targetAmount ?? existingGoal.targetAmount.toString();

  const currentAmount =
    goalData.currentAmount ?? existingGoal.currentAmount.toString();

  const targetCents = toCents(targetAmount);

  const currentCents = toCents(currentAmount);

  if (currentCents > targetCents) {
    throw createError(
      "Current amount cannot be greater than target amount.",
      400,
    );
  }

  if (goalData.targetDate && goalData.targetDate <= new Date()) {
    throw createError("Target date must be in the future.", 400);
  }

  if (
    Object.prototype.hasOwnProperty.call(goalData, "plannedMonthlyContribution")
  ) {
    validatePlannedContribution({
      value: goalData.plannedMonthlyContribution,

      remainingAmountCents: Math.max(targetCents - currentCents, 0),
    });
  }

  const goal = await goalRepository.update(workspaceId, goalId, goalData);

  return mapGoal(goal);
};

// SET ACTIVE STATUS

const setGoalActiveStatus = async (workspaceId, goalId, isActive) => {
  const existingGoal = await goalRepository.findById(workspaceId, goalId);

  if (!existingGoal) {
    throw createError("Goal not found.", 404);
  }

  const goal = await goalRepository.update(workspaceId, goalId, {
    isActive,
  });

  return mapGoal(goal);
};

// SET PLANNED MONTHLY CONTRIBUTION
//
// This is the domain action used by:
//
// UPDATE_GOAL_CONTRIBUTION
//
// IMPORTANT:
//
// This does NOT modify currentAmount.
//
// Therefore clicking a Suggestion does NOT pretend that
// money has already been transferred/saved.
//
// It changes only the user's intended monthly plan.
//
// expectedCurrentAmount provides optimistic concurrency.
//
// Example:
//
// Suggestion generated when:
//
// plannedMonthlyContribution = R1,000
//
// User manually changes it to R1,500.
//
// Old Suggestion later attempts:
//
// expectedCurrentAmount = R1,000
// plannedMonthlyContribution = R2,000
//
// Result:
//
// 409 stale Suggestion.
//
// We do not overwrite the user's newer decision.

const setPlannedMonthlyContribution = async (
  workspaceId,
  {
    goalId,

    plannedMonthlyContribution,

    expectedCurrentAmount = null,
  },
) => {
  if (!goalId) {
    throw createError("Goal ID is required.", 400);
  }

  const existingGoal = await goalRepository.findById(workspaceId, goalId);

  if (!existingGoal) {
    throw createError("Goal not found.", 404);
  }

  const mappedExisting = mapGoal(existingGoal);

  if (mappedExisting.status === "COMPLETED") {
    throw createError(
      "Completed goals cannot receive a new monthly contribution plan.",
      409,
    );
  }

  if (mappedExisting.status === "PAST_DUE") {
    throw createError(
      "Past-due goals must be reviewed before changing the monthly contribution.",
      409,
    );
  }

  if (existingGoal.isActive === false) {
    throw createError(
      "Inactive goals cannot receive a monthly contribution update.",
      409,
    );
  }

  const targetCents = toCents(existingGoal.targetAmount);

  const currentAmountCents = toCents(existingGoal.currentAmount);

  const remainingAmountCents = Math.max(targetCents - currentAmountCents, 0);

  const targetContributionCents = validatePlannedContribution({
    value: plannedMonthlyContribution,

    remainingAmountCents,
  });

  if (targetContributionCents === null) {
    throw createError("Planned monthly contribution is required.", 400);
  }

  const currentStoredCents =
    existingGoal.plannedMonthlyContribution !== null &&
    existingGoal.plannedMonthlyContribution !== undefined
      ? toCents(existingGoal.plannedMonthlyContribution)
      : null;

  // ==================================================
  // STALE SUGGESTION CHECK
  // ==================================================

  if (expectedCurrentAmount !== null && expectedCurrentAmount !== undefined) {
    const expectedCents = toCents(expectedCurrentAmount);

    const effectiveCurrentCents =
      currentStoredCents ?? toCents(mappedExisting.requiredMonthlyContribution);

    if (expectedCents !== effectiveCurrentCents) {
      throw createError(
        "This Goal has changed since the Suggestion was created. Refresh Suggestions before applying it.",
        409,
      );
    }
  }

  // ==================================================
  // IDEMPOTENT
  // ==================================================

  if (
    currentStoredCents !== null &&
    currentStoredCents === targetContributionCents
  ) {
    return {
      changed: false,

      goal: mappedExisting,

      previousAmount: formatMoney(currentStoredCents),

      plannedMonthlyContribution: formatMoney(targetContributionCents),
    };
  }

  const updated = await goalRepository.update(workspaceId, goalId, {
    plannedMonthlyContribution: formatMoney(targetContributionCents),
  });

  if (!updated) {
    throw createError("Goal not found.", 404);
  }

  return {
    changed: true,

    goal: mapGoal(updated),

    previousAmount:
      currentStoredCents !== null ? formatMoney(currentStoredCents) : null,

    plannedMonthlyContribution: formatMoney(targetContributionCents),
  };
};

// CLEAR PLANNED MONTHLY CONTRIBUTION
//
// Returns Goal to automatic required-contribution mode.

const clearPlannedMonthlyContribution = async (workspaceId, goalId) => {
  const existingGoal = await goalRepository.findById(workspaceId, goalId);

  if (!existingGoal) {
    throw createError("Goal not found.", 404);
  }

  if (
    existingGoal.plannedMonthlyContribution === null ||
    existingGoal.plannedMonthlyContribution === undefined
  ) {
    return {
      changed: false,

      goal: mapGoal(existingGoal),
    };
  }

  const updated = await goalRepository.update(workspaceId, goalId, {
    plannedMonthlyContribution: null,
  });

  return {
    changed: true,

    goal: mapGoal(updated),
  };
};

// ACTIVE GOAL SUMMARY
//
// requiredMonthlyContribution
// = what all goals mathematically require.
//
// plannedMonthlyContribution
// = explicit plans only.
//
// monthlyCommitment
// = what Financial Plan should reserve.
//
// For a Goal without an explicit plan:
//
// monthlyCommitment falls back to required contribution.

const getActiveGoalSummary = async (workspaceId) => {
  const goals = await getActiveGoals(workspaceId);

  const activeGoals = goals.filter((goal) => goal.status !== "COMPLETED");

  const requiredMonthlyCents = activeGoals.reduce(
    (total, goal) => total + toCents(goal.requiredMonthlyContribution),
    0,
  );

  const explicitPlannedMonthlyCents = activeGoals.reduce(
    (total, goal) =>
      total +
      (goal.plannedMonthlyContribution !== null
        ? toCents(goal.plannedMonthlyContribution)
        : 0),
    0,
  );

  const monthlyCommitmentCents = activeGoals.reduce(
    (total, goal) => total + toCents(goal.effectiveMonthlyContribution),
    0,
  );

  const remainingGoalCents = activeGoals.reduce(
    (total, goal) => total + toCents(goal.remainingAmount),
    0,
  );

  return {
    activeGoalCount: activeGoals.length,

    requiredMonthlyContribution: formatMoney(requiredMonthlyCents),

    plannedMonthlyContribution: formatMoney(explicitPlannedMonthlyCents),

    monthlyCommitment: formatMoney(monthlyCommitmentCents),

    totalRemainingGoalAmount: formatMoney(remainingGoalCents),

    goals: activeGoals,
  };
};

// DELETE GOAL

const deleteGoal = async (workspaceId, goalId) => {
  const goal = await goalRepository.delete(workspaceId, goalId);

  if (!goal) {
    throw createError("Goal not found.", 404);
  }

  return {
    id: goal.id,
  };
};

// EXPORT

const goalService = {
  createGoal,

  getGoals,

  getActiveGoals,

  getGoal,

  updateGoal,

  setGoalActiveStatus,

  setPlannedMonthlyContribution,

  clearPlannedMonthlyContribution,

  getActiveGoalSummary,

  deleteGoal,
};

export default goalService;
