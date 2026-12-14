import debtRepository from "./debt.repository.js";

// MONEY HELPERS

const toCents = (value) => {
  return Math.round(Number(value ?? 0) * 100);
};

const formatMoney = (cents) => {
  return (cents / 100).toFixed(2);
};

// ESTIMATED MONTHLY INTEREST
//
// This is only an estimate:
//
// current balance
// × annual rate
// ÷ 12
//
// Actual lender calculations may differ.

const calculateEstimatedMonthlyInterest = (currentBalance, interestRate) => {
  if (interestRate === null || interestRate === undefined) {
    return null;
  }

  const balance = Number(currentBalance);

  const annualRate = Number(interestRate) / 100;

  const monthlyInterest = (balance * annualRate) / 12;

  return monthlyInterest.toFixed(2);
};

// PAYOFF PROGRESS

const calculateProgress = (originalBalance, currentBalance) => {
  if (originalBalance === null || originalBalance === undefined) {
    return null;
  }

  const original = Number(originalBalance);

  const current = Number(currentBalance);

  if (original <= 0) {
    return null;
  }

  const paid = original - current;

  const percentage = (paid / original) * 100;

  return Number(Math.max(0, Math.min(percentage, 100)).toFixed(2));
};

// MAP DEBT

const mapDebt = (debt) => {
  return {
    id: debt.id,

    name: debt.name,

    description: debt.description,

    debtType: debt.debtType,

    originalBalance:
      debt.originalBalance !== null ? debt.originalBalance.toString() : null,

    currentBalance: debt.currentBalance.toString(),

    interestRate:
      debt.interestRate !== null ? debt.interestRate.toString() : null,

    minimumPayment: debt.minimumPayment.toString(),

    plannedMonthlyPayment: debt.plannedMonthlyPayment.toString(),

    estimatedMonthlyInterest: calculateEstimatedMonthlyInterest(
      debt.currentBalance,
      debt.interestRate,
    ),

    payoffProgressPercentage: calculateProgress(
      debt.originalBalance,
      debt.currentBalance,
    ),

    dueDay: debt.dueDay,

    startDate: debt.startDate,

    targetPayoffDate: debt.targetPayoffDate,

    priority: debt.priority,

    isActive: debt.isActive,

    status:
      Number(debt.currentBalance) <= 0
        ? "PAID_OFF"
        : debt.isActive
          ? "ACTIVE"
          : "INACTIVE",

    createdAt: debt.createdAt,

    updatedAt: debt.updatedAt,
  };
};

// CREATE DEBT

const createDebt = async (workspaceId, debtData) => {
  const debt = await debtRepository.create(workspaceId, debtData);

  return mapDebt(debt);
};

// GET ALL

const getDebts = async (workspaceId) => {
  const debts = await debtRepository.findAll(workspaceId);

  return debts.map(mapDebt);
};

// GET ACTIVE

const getActiveDebts = async (workspaceId) => {
  const debts = await debtRepository.findActive(workspaceId);

  return debts.map(mapDebt);
};

// GET ONE

const getDebt = async (workspaceId, debtId) => {
  const debt = await debtRepository.findById(workspaceId, debtId);

  if (!debt) {
    const error = new Error("Debt not found.");

    error.statusCode = 404;

    throw error;
  }

  return mapDebt(debt);
};

// ACTIVE DEBT SUMMARY
//
// This will later feed the Financial Plan.

const getDebtSummary = async (workspaceId) => {
  const debts = await debtRepository.findActive(workspaceId);

  let totalBalanceCents = 0;

  let totalMinimumCents = 0;

  let totalPlannedCents = 0;

  let estimatedInterestCents = 0;

  for (const debt of debts) {
    totalBalanceCents += toCents(debt.currentBalance);

    totalMinimumCents += toCents(debt.minimumPayment);

    totalPlannedCents += toCents(debt.plannedMonthlyPayment);

    const estimatedInterest = calculateEstimatedMonthlyInterest(
      debt.currentBalance,
      debt.interestRate,
    );

    if (estimatedInterest !== null) {
      estimatedInterestCents += toCents(estimatedInterest);
    }
  }

  return {
    activeDebtCount: debts.length,

    totalCurrentBalance: formatMoney(totalBalanceCents),

    totalMinimumPayment: formatMoney(totalMinimumCents),

    totalPlannedMonthlyPayment: formatMoney(totalPlannedCents),

    estimatedMonthlyInterest: formatMoney(estimatedInterestCents),

    debts: debts.map(mapDebt),
  };
};

// UPDATE

const updateDebt = async (workspaceId, debtId, debtData) => {
  const existing = await debtRepository.findById(workspaceId, debtId);

  if (!existing) {
    const error = new Error("Debt not found.");

    error.statusCode = 404;

    throw error;
  }

  // ====================================================
  // VALIDATE PAYMENT RELATIONSHIP
  //
  // Handles PATCH requests where only one of the two
  // payment values is supplied.
  // ====================================================

  const minimumPayment =
    debtData.minimumPayment ?? existing.minimumPayment.toString();

  const plannedPayment =
    debtData.plannedMonthlyPayment ?? existing.plannedMonthlyPayment.toString();

  if (Number(plannedPayment) < Number(minimumPayment)) {
    const error = new Error(
      "Planned monthly payment cannot be lower than the minimum payment.",
    );

    error.statusCode = 400;

    throw error;
  }

  const debt = await debtRepository.update(workspaceId, debtId, debtData);

  return mapDebt(debt);
};

// SET ACTIVE

const setDebtActive = async (workspaceId, debtId, isActive) => {
  const debt = await debtRepository.setActive(workspaceId, debtId, isActive);

  if (!debt) {
    const error = new Error("Debt not found.");

    error.statusCode = 404;

    throw error;
  }

  return mapDebt(debt);
};

// ARCHIVE

const archiveDebt = async (workspaceId, debtId) => {
  const debt = await debtRepository.archive(workspaceId, debtId);

  if (!debt) {
    const error = new Error("Debt not found.");

    error.statusCode = 404;

    throw error;
  }

  return {
    id: debt.id,

    isActive: false,
  };
};

// EXPORT

const debtService = {
  createDebt,
  getDebts,
  getActiveDebts,
  getDebt,
  getDebtSummary,
  updateDebt,
  setDebtActive,
  archiveDebt,
};

export default debtService;
