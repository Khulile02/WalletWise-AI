import budgetService from "../../modules/finance/budgets/budget.service.js";
import goalService from "../../modules/finance/goals/goal.service.js";
import debtService from "../../modules/finance/debts/debt.service.js";
import billService from "../../modules/finance/bills/bill.service.js";

// MONEY HELPERS

const toCents = (value) => {
  return Math.round(Number(value ?? 0) * 100);
};

const formatMoney = (cents) => {
  return (cents / 100).toFixed(2);
};

// PERCENTAGE

const percentageOfIncome = (amountCents, incomeCents) => {
  if (incomeCents <= 0) {
    return 0;
  }

  return Number(((amountCents / incomeCents) * 100).toFixed(2));
};

// PLAN STATUS
//
// SHORTFALL
// Planned commitments exceed expected income.
//
// NO_INCOME
// No expected income.
//
// TIGHT
// Remaining buffer is below 10% of expected income.
//
// HEALTHY
// At least 10% of expected income remains.

const getPlanStatus = (expectedIncomeCents, remainingBufferCents) => {
  if (remainingBufferCents < 0) {
    return "SHORTFALL";
  }

  if (expectedIncomeCents <= 0) {
    return "NO_INCOME";
  }

  const bufferPercentage = (remainingBufferCents / expectedIncomeCents) * 100;

  if (bufferPercentage < 10) {
    return "TIGHT";
  }

  return "HEALTHY";
};

// GET MONTHLY FINANCIAL PLAN
//
// COMBINES:
//
// Budget
// Bills
// Active Goals
// Active Debts
// Actual Transactions
//
// IMPORTANT:
//
// There are now TWO bill values:
//
// totalExpected
// = all bills scheduled for the month.
// Used for MONTHLY PLANNING.
//
// outstandingTotal
// = bills that do not appear to have been paid yet.
// Used for CURRENT CASH POSITION.
//
// This prevents an already-paid bill from being counted
// once in actual spending and then reserved again.

const getMonthlyFinancialPlan = async (workspaceId, year, month) => {
  // ====================================================
  // GET FINANCIAL DOMAIN DATA
  // ====================================================

  const [budget, goals, debts, bills] = await Promise.all([
    budgetService.getBudgetByPeriod(workspaceId, year, month),

    goalService.getActiveGoalSummary(workspaceId),

    debtService.getDebtSummary(workspaceId),

    billService.getMonthlyBills(workspaceId, year, month),
  ]);

  // ====================================================
  // EXPECTED INCOME
  //
  // Currently comes from the applicable Budget version.
  // ====================================================

  const expectedIncomeCents = toCents(budget.expectedIncome);

  // ====================================================
  // CATEGORY BUDGET
  //
  // Flexible/planned category spending.
  // ====================================================

  const categoryBudgetCents = toCents(budget.plannedCategoryTotal);

  // ====================================================
  // BILLS - FULL MONTHLY PLAN
  //
  // All scheduled bills belong in the month's PLANNED
  // commitments, whether already paid or not.
  // ====================================================

  const billCommitmentCents = toCents(bills.totalExpected);

  // ====================================================
  // BILLS - CURRENT OUTSTANDING
  //
  // Only unpaid bills should be reserved against the
  // CURRENT cash position.
  //
  // Fallback to totalExpected for backward compatibility
  // if an older Bill service response does not yet expose
  // outstandingTotal.
  // ====================================================

  const outstandingBillCommitmentCents = toCents(
    bills.outstandingTotal ?? bills.totalExpected,
  );

  const paidBillCommitmentCents = toCents(
    bills.paidExpectedTotal ??
      Number(bills.totalExpected ?? 0) -
        Number(bills.outstandingTotal ?? bills.totalExpected ?? 0),
  );

  // ====================================================
  // GOALS
  //
  // Only active goals contribute to the plan.
  //
  // NOTE:
  // Goal-to-transaction matching is not implemented yet.
  // The full goal requirement is still reserved below.
  // ====================================================

  const activeGoalContributionCents = toCents(
    goals.requiredMonthlyContribution,
  );

  // ====================================================
  // DEBTS
  //
  // Uses planned monthly repayments.
  //
  // The total outstanding debt balance is NOT deducted
  // from monthly income.
  //
  // NOTE:
  // Debt-payment-to-transaction matching is not
  // implemented yet. The full planned repayment is still
  // reserved below.
  // ====================================================

  const debtRepaymentCents = toCents(debts.totalPlannedMonthlyPayment);

  // ====================================================
  // TOTAL PLANNED
  //
  // This is the MONTHLY PLAN:
  //
  // Category Budget
  // + All scheduled Bills
  // + Goals
  // + Debt Repayments
  //
  // We intentionally use totalExpected bills here.
  // Paying a bill does not mean it was not part of the
  // month's original financial plan.
  // ====================================================

  const totalPlannedCents =
    categoryBudgetCents +
    billCommitmentCents +
    activeGoalContributionCents +
    debtRepaymentCents;

  // ====================================================
  // REMAINING PLANNED BUFFER
  // ====================================================

  const remainingBufferCents = expectedIncomeCents - totalPlannedCents;

  // ====================================================
  // SHORTFALL
  // ====================================================

  const shortfallCents =
    remainingBufferCents < 0 ? Math.abs(remainingBufferCents) : 0;

  // ====================================================
  // PLAN STATUS
  //
  // This is still based on the complete monthly PLAN.
  // ====================================================

  const status = getPlanStatus(expectedIncomeCents, remainingBufferCents);

  // ====================================================
  // ACTUAL TRANSACTION POSITION
  //
  // Budget Service calculates these from POSTED
  // canonical Transactions for the requested month.
  // ====================================================

  const actualIncomeCents = toCents(budget.actualIncome);

  const actualSpendingCents = toCents(budget.actualSpending);

  const cashRemainingBeforeCommitmentsCents =
    actualIncomeCents - actualSpendingCents;

  // ====================================================
  // AFTER GOAL REQUIREMENT
  //
  // Goal payment matching does not exist yet, therefore
  // the full requirement is currently reserved.
  // ====================================================

  const cashRemainingAfterGoalRequirementCents =
    cashRemainingBeforeCommitmentsCents - activeGoalContributionCents;

  // ====================================================
  // AFTER DEBT REQUIREMENT
  //
  // Debt payment matching does not exist yet, therefore
  // the full planned repayment is currently reserved.
  // ====================================================

  const cashRemainingAfterDebtRequirementCents =
    cashRemainingAfterGoalRequirementCents - debtRepaymentCents;

  // ====================================================
  // AFTER OUTSTANDING BILL REQUIREMENT
  //
  // THIS IS THE IMPORTANT CHANGE.
  //
  // Previously:
  //
  // actual spending
  // - ALL monthly bills
  //
  // That could double-count bills already present in
  // actual spending.
  //
  // Now:
  //
  // actual spending
  // - only OUTSTANDING bills
  // ====================================================

  const cashRemainingAfterBillRequirementCents =
    cashRemainingAfterDebtRequirementCents - outstandingBillCommitmentCents;

  // ====================================================
  // RESPONSE
  // ====================================================

  return {
    // ==================================================
    // PERIOD
    // ==================================================

    period: {
      year,
      month,
    },

    // ==================================================
    // STATUS
    //
    // Represents MONTHLY PLAN health.
    // ==================================================

    status,

    // ==================================================
    // PLANNED
    // ==================================================

    planned: {
      expectedIncome: formatMoney(expectedIncomeCents),

      categoryBudgetTotal: formatMoney(categoryBudgetCents),

      // All scheduled bills for the month.
      billCommitments: formatMoney(billCommitmentCents),

      // Bills already satisfied by matching transactions.
      paidBillCommitments: formatMoney(paidBillCommitmentCents),

      // Bills that still need cash reserved.
      outstandingBillCommitments: formatMoney(outstandingBillCommitmentCents),

      activeGoalContribution: formatMoney(activeGoalContributionCents),

      debtRepayments: formatMoney(debtRepaymentCents),

      totalPlanned: formatMoney(totalPlannedCents),

      remainingBuffer: formatMoney(Math.max(remainingBufferCents, 0)),

      shortfall: formatMoney(shortfallCents),
    },

    // ==================================================
    // PERCENTAGES
    //
    // These describe the complete MONTHLY PLAN.
    // ==================================================

    percentages: {
      categoryBudget: percentageOfIncome(
        categoryBudgetCents,
        expectedIncomeCents,
      ),

      bills: percentageOfIncome(billCommitmentCents, expectedIncomeCents),

      outstandingBills: percentageOfIncome(
        outstandingBillCommitmentCents,
        expectedIncomeCents,
      ),

      activeGoals: percentageOfIncome(
        activeGoalContributionCents,
        expectedIncomeCents,
      ),

      debtRepayments: percentageOfIncome(
        debtRepaymentCents,
        expectedIncomeCents,
      ),

      totalPlanned: percentageOfIncome(totalPlannedCents, expectedIncomeCents),

      buffer: percentageOfIncome(
        Math.max(remainingBufferCents, 0),
        expectedIncomeCents,
      ),

      shortfall: percentageOfIncome(shortfallCents, expectedIncomeCents),
    },

    // ==================================================
    // ACTUAL
    // ==================================================

    actual: {
      actualIncome: formatMoney(actualIncomeCents),

      actualSpending: formatMoney(actualSpendingCents),

      // Actual income minus actual spending.
      cashRemainingBeforeCommitments: formatMoney(
        cashRemainingBeforeCommitmentsCents,
      ),

      // Kept for current frontend compatibility.
      cashRemainingBeforeGoals: formatMoney(
        cashRemainingBeforeCommitmentsCents,
      ),

      cashRemainingAfterGoalRequirement: formatMoney(
        cashRemainingAfterGoalRequirementCents,
      ),

      cashRemainingAfterDebtRequirement: formatMoney(
        cashRemainingAfterDebtRequirementCents,
      ),

      // Only outstanding bills are subtracted here.
      cashRemainingAfterBillRequirement: formatMoney(
        cashRemainingAfterBillRequirementCents,
      ),

      // Useful context for frontend / Coach.
      monthlyBillCommitments: formatMoney(billCommitmentCents),

      paidBillCommitments: formatMoney(paidBillCommitmentCents),

      outstandingBillCommitments: formatMoney(outstandingBillCommitmentCents),

      // Final CURRENT position after remaining
      // commitments.
      cashRemainingAfterPlannedCommitments: formatMoney(
        cashRemainingAfterBillRequirementCents,
      ),
    },

    // ==================================================
    // DOMAIN DETAILS
    // ==================================================

    budget,

    bills,

    goals,

    debts,
  };
};

// EXPORT

const financialPlanService = {
  getMonthlyFinancialPlan,
};

export default financialPlanService;
