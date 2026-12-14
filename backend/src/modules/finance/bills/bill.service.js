import billRepository from "./bill.repository.js";

// MONEY

const toCents = (value) => {
  return Math.round(Number(value ?? 0) * 100);
};

const formatMoney = (cents) => {
  return (cents / 100).toFixed(2);
};

// TEXT NORMALISATION

const normalizeText = (value) => {
  return String(value ?? "")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
};

// MONTH INDEX

const getMonthIndex = (year, month) => {
  return year * 12 + (month - 1);
};

// LAST DAY

const getLastDayOfMonth = (year, month) => {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
};

// BUILD DUE DATE

const buildDueDate = (bill, year, month) => {
  const anchorDay = bill.startDate.getUTCDate();

  const lastDay = getLastDayOfMonth(year, month);

  const dueDay = Math.min(anchorDay, lastDay);

  return new Date(Date.UTC(year, month - 1, dueDay));
};

// IS BILL DUE IN MONTH

const getOccurrenceForMonth = (bill, year, month) => {
  const startYear = bill.startDate.getUTCFullYear();

  const startMonth = bill.startDate.getUTCMonth() + 1;

  const startIndex = getMonthIndex(startYear, startMonth);

  const requestedIndex = getMonthIndex(year, month);

  const difference = requestedIndex - startIndex;

  if (difference < 0) {
    return null;
  }

  let occurs = false;

  switch (bill.frequency) {
    case "ONCE":
      occurs = difference === 0;

      break;

    case "MONTHLY":
      occurs = true;

      break;

    case "QUARTERLY":
      occurs = difference % 3 === 0;

      break;

    case "YEARLY":
      occurs = difference % 12 === 0;

      break;

    default:
      occurs = false;
  }

  if (!occurs) {
    return null;
  }

  const dueDate = buildDueDate(bill, year, month);

  if (
    bill.frequency === "ONCE" &&
    dueDate.getUTCDate() !== bill.startDate.getUTCDate()
  ) {
    return null;
  }

  if (bill.endDate && dueDate > bill.endDate) {
    return null;
  }

  return dueDate;
};

// VALIDATE REFERENCES

const validateReferences = async (workspaceId, billData) => {
  if (billData.categoryId) {
    const category = await billRepository.findCategoryById(
      workspaceId,
      billData.categoryId,
    );

    if (!category) {
      const error = new Error("Category not found.");

      error.statusCode = 404;

      throw error;
    }

    if (category.categoryType === "INCOME") {
      const error = new Error(
        "An income-only category cannot be assigned to a bill.",
      );

      error.statusCode = 400;

      throw error;
    }
  }

  if (billData.merchantId) {
    const merchant = await billRepository.findMerchantById(
      workspaceId,
      billData.merchantId,
    );

    if (!merchant) {
      const error = new Error("Merchant not found.");

      error.statusCode = 404;

      throw error;
    }
  }
};

// MAP BILL

const mapBill = (bill) => {
  return {
    id: bill.id,

    name: bill.name,

    description: bill.description,

    expectedAmount: bill.expectedAmount.toString(),

    amountType: bill.amountType,

    frequency: bill.frequency,

    startDate: bill.startDate,

    endDate: bill.endDate,

    autoPay: bill.autoPay,

    isActive: bill.isActive,

    category: bill.category
      ? {
          id: bill.category.id,

          name: bill.category.name,
        }
      : null,

    merchant: bill.merchant
      ? {
          id: bill.merchant.id,

          name: bill.merchant.name,
        }
      : null,

    createdAt: bill.createdAt,

    updatedAt: bill.updatedAt,
  };
};

// TRANSACTION MERCHANT NAME

const getTransactionMerchantName = (transaction) => {
  return transaction.merchant?.name ?? transaction.merchantName ?? null;
};

// FIXED BILL AMOUNT MATCH
//
// Fixed bills may vary slightly.
//
// Example:
//
// expected Netflix = R199
// actual Netflix   = R206.16
//
// We allow the larger of:
//
// - 15%
// - R25
//
// This prevents tiny price changes from making a bill
// look unpaid.

const isFixedAmountMatch = (expectedCents, actualCents) => {
  const percentageTolerance = Math.round(expectedCents * 0.15);

  const toleranceCents = Math.max(2500, percentageTolerance);

  return Math.abs(actualCents - expectedCents) <= toleranceCents;
};

// DAYS BETWEEN

const getDaysDifference = (firstDate, secondDate) => {
  const milliseconds = Math.abs(
    new Date(firstDate).getTime() - new Date(secondDate).getTime(),
  );

  return Math.floor(milliseconds / (1000 * 60 * 60 * 24));
};

// SCORE BILL PAYMENT CANDIDATE
//
// Higher score = stronger match.
//
// Matching priority:
//
// 1. Exact Merchant relation
// 2. Stored merchant name
// 3. Bill name in transaction description
//
// Fixed bills also require a sensible amount match.
//
// We never use category alone because that could mark an
// unrelated purchase as a bill payment.

const scoreBillTransaction = (bill, dueDate, transaction) => {
  const expectedCents = toCents(bill.expectedAmount);

  const actualCents = toCents(transaction.amount);

  if (
    bill.amountType === "FIXED" &&
    !isFixedAmountMatch(expectedCents, actualCents)
  ) {
    return null;
  }

  let score = 0;

  // ====================================================
  // STRONGEST MATCH:
  // EXACT MERCHANT ID
  // ====================================================

  if (bill.merchantId) {
    if (transaction.merchantId !== bill.merchantId) {
      return null;
    }

    score += 100;
  } else {
    // ==================================================
    // TEXT MATCHING
    // ==================================================

    const billMerchant = normalizeText(bill.merchant?.name);

    const billName = normalizeText(bill.name);

    const transactionMerchant = normalizeText(
      getTransactionMerchantName(transaction),
    );

    const description = normalizeText(transaction.description);

    let textMatched = false;

    if (
      billMerchant &&
      transactionMerchant &&
      billMerchant === transactionMerchant
    ) {
      score += 80;

      textMatched = true;
    } else if (billMerchant && description.includes(billMerchant)) {
      score += 70;

      textMatched = true;
    } else if (
      billName &&
      transactionMerchant &&
      billName === transactionMerchant
    ) {
      score += 60;

      textMatched = true;
    } else if (billName.length >= 4 && description.includes(billName)) {
      score += 50;

      textMatched = true;
    }

    if (!textMatched) {
      return null;
    }
  }

  // ====================================================
  // AMOUNT CLOSENESS
  // ====================================================

  if (expectedCents > 0) {
    const difference = Math.abs(actualCents - expectedCents);

    if (difference === 0) {
      score += 20;
    } else if (difference <= expectedCents * 0.05) {
      score += 15;
    } else if (difference <= expectedCents * 0.15) {
      score += 10;
    }
  }

  // ====================================================
  // DUE-DATE CLOSENESS
  //
  // Only used as a tie-breaker.
  // ====================================================

  const daysDifference = getDaysDifference(dueDate, transaction.bookedAt);

  score += Math.max(10 - Math.min(daysDifference, 10), 0);

  return score;
};

// FIND MATCHED BILL TRANSACTION
//
// A transaction may satisfy only ONE bill.

const findMatchedTransaction = (
  bill,
  dueDate,
  transactions,
  claimedTransactionIds,
) => {
  const candidates = [];

  for (const transaction of transactions) {
    if (claimedTransactionIds.has(transaction.id)) {
      continue;
    }

    const score = scoreBillTransaction(bill, dueDate, transaction);

    if (score === null) {
      continue;
    }

    candidates.push({
      transaction,

      score,
    });
  }

  if (candidates.length === 0) {
    return null;
  }

  candidates.sort((first, second) => {
    if (second.score !== first.score) {
      return second.score - first.score;
    }

    return (
      new Date(first.transaction.bookedAt) -
      new Date(second.transaction.bookedAt)
    );
  });

  return candidates[0].transaction;
};

// CREATE MATCHED TRANSACTION RESPONSE

const mapMatchedTransaction = (transaction) => {
  if (!transaction) {
    return null;
  }

  return {
    id: transaction.id,

    amount: transaction.amount.toString(),

    bookedAt: transaction.bookedAt,

    description: transaction.description,

    merchantId: transaction.merchantId,

    merchantName: getTransactionMerchantName(transaction),
  };
};

// CREATE

const createBill = async (workspaceId, billData) => {
  await validateReferences(workspaceId, billData);

  const bill = await billRepository.create(workspaceId, billData);

  return mapBill(bill);
};

// ALL

const getBills = async (workspaceId) => {
  const bills = await billRepository.findAll(workspaceId);

  return bills.map(mapBill);
};

// ACTIVE

const getActiveBills = async (workspaceId) => {
  const bills = await billRepository.findActive(workspaceId);

  return bills.map(mapBill);
};

// RESOLVE SUGGESTED BILL
//
// Used by approved WalletWise Suggestions.
//
// Example:
//
// Python finds:
//
// Netflix
// R219
// Monthly
//
// Suggestion:
//
// "Add Netflix as a monthly bill?"
//
// User:
//
// [ Add Bill ]
//
// The action layer calls:
//
// billService.resolveSuggestedBill()
//
// IMPORTANT:
//
// This method is IDEMPOTENT.
//
// If the Bill already exists:
// → reuse it.
//
// If it does not exist:
// → create it.
//
// This prevents retries or repeated pattern detection
// from creating duplicate Bills.

const resolveSuggestedBill = async (workspaceId, billData) => {
  // ==================================================
  // NAME
  // ==================================================

  const billName = String(billData?.name ?? "").trim();

  if (!billName) {
    const error = new Error("Bill name is required.");

    error.statusCode = 422;

    throw error;
  }

  // ==================================================
  // EXPECTED AMOUNT
  // ==================================================

  const expectedAmount = Number(billData?.expectedAmount);

  if (!Number.isFinite(expectedAmount) || expectedAmount <= 0) {
    const error = new Error("Bill expected amount must be greater than zero.");

    error.statusCode = 422;

    throw error;
  }

  // ==================================================
  // FREQUENCY
  // ==================================================

  const frequency = String(billData?.frequency ?? "MONTHLY").toUpperCase();

  if (!["ONCE", "MONTHLY", "QUARTERLY", "YEARLY"].includes(frequency)) {
    const error = new Error("Bill frequency is invalid.");

    error.statusCode = 422;

    throw error;
  }

  // ==================================================
  // AMOUNT TYPE
  // ==================================================

  const amountType = String(billData?.amountType ?? "FIXED").toUpperCase();

  if (!["FIXED", "VARIABLE"].includes(amountType)) {
    const error = new Error("Bill amount type is invalid.");

    error.statusCode = 422;

    throw error;
  }

  // ==================================================
  // VALIDATE REFERENCES AGAIN
  //
  // Category / Merchant may have changed since the
  // Suggestion was generated.
  // ==================================================

  await validateReferences(workspaceId, {
    categoryId: billData.categoryId ?? null,

    merchantId: billData.merchantId ?? null,
  });

  // ==================================================
  // NORMALISE START DATE
  // ==================================================

  const startDate = billData.startDate
    ? new Date(billData.startDate)
    : new Date();

  if (Number.isNaN(startDate.getTime())) {
    const error = new Error("Bill start date is invalid.");

    error.statusCode = 422;

    throw error;
  }

  // ==================================================
  // NORMALISE END DATE
  // ==================================================

  let endDate = null;

  if (billData.endDate) {
    endDate = new Date(billData.endDate);

    if (Number.isNaN(endDate.getTime())) {
      const error = new Error("Bill end date is invalid.");

      error.statusCode = 422;

      throw error;
    }

    if (endDate < startDate) {
      const error = new Error("Bill end date cannot be before start date.");

      error.statusCode = 422;

      throw error;
    }
  }

  // ==================================================
  // LOAD ACTIVE BILLS
  // ==================================================

  const activeBills = await billRepository.findActive(workspaceId);

  const normalizedName = normalizeText(billName);

  const expectedCents = toCents(expectedAmount);

  // ==================================================
  // FIND EXISTING MATCH
  //
  // We check:
  //
  // 1. Merchant
  // 2. Name
  // 3. Frequency
  // 4. Amount compatibility
  //
  // This prevents:
  //
  // Netflix monthly
  //
  // from being duplicated by:
  //
  // Netflix monthly
  //
  // while allowing genuinely different recurring
  // commitments if necessary.
  // ==================================================

  const existing =
    activeBills.find((bill) => {
      // ============================================
      // FREQUENCY MUST MATCH
      // ============================================

      if (bill.frequency !== frequency) {
        return false;
      }

      // ============================================
      // IDENTITY
      // ============================================

      const merchantMatched = Boolean(
        billData.merchantId &&
        bill.merchantId &&
        bill.merchantId === billData.merchantId,
      );

      const names = [bill.name, bill.merchant?.name]
        .map(normalizeText)
        .filter(Boolean);

      const nameMatched = names.some((name) => name === normalizedName);

      if (!merchantMatched && !nameMatched) {
        return false;
      }

      // ============================================
      // AMOUNT
      //
      // Variable bills are allowed to vary.
      //
      // Fixed bills use the same tolerance rules as
      // payment matching.
      // ============================================

      if (bill.amountType === "VARIABLE" || amountType === "VARIABLE") {
        return true;
      }

      return isFixedAmountMatch(toCents(bill.expectedAmount), expectedCents);
    }) ?? null;

  // ==================================================
  // ALREADY EXISTS
  // ==================================================

  if (existing) {
    return {
      created: false,

      existing: true,

      bill: mapBill(existing),
    };
  }

  // ==================================================
  // CREATE
  // ==================================================

  const bill = await billRepository.create(workspaceId, {
    name: billName,

    description: billData.description ?? null,

    expectedAmount,

    amountType,

    frequency,

    startDate,

    endDate,

    autoPay: billData.autoPay === true,

    categoryId: billData.categoryId ?? null,

    merchantId: billData.merchantId ?? null,
  });

  return {
    created: true,

    existing: false,

    bill: mapBill(bill),
  };
};

// ONE

const getBill = async (workspaceId, billId) => {
  const bill = await billRepository.findById(workspaceId, billId);

  if (!bill) {
    const error = new Error("Bill not found.");

    error.statusCode = 404;

    throw error;
  }

  return mapBill(bill);
};

// MONTHLY BILL SUMMARY
//
// Two different truths are exposed:
//
// totalExpected
// = what was scheduled for the whole month.
//
// outstandingTotal
// = what still appears unpaid based on posted
//   transactions.
//
// Financial planning can keep using totalExpected.
//
// Current cash-position calculations should use
// outstandingTotal.

const getMonthlyBills = async (workspaceId, year, month) => {
  const [bills, transactions] = await Promise.all([
    billRepository.findActive(workspaceId),

    billRepository.findPostedOutflowsForMonth(workspaceId, year, month),
  ]);

  const dueBills = [];

  const claimedTransactionIds = new Set();

  let totalExpectedCents = 0;

  let fixedCents = 0;

  let variableCents = 0;

  let autoPayCents = 0;

  let paidExpectedCents = 0;

  let matchedTransactionCents = 0;

  let outstandingCents = 0;

  let outstandingAutoPayCents = 0;

  let paidBillCount = 0;

  let outstandingBillCount = 0;

  // ====================================================
  // BUILD OCCURRENCES FIRST
  // ====================================================

  const occurrences = [];

  for (const bill of bills) {
    const dueDate = getOccurrenceForMonth(bill, year, month);

    if (!dueDate) {
      continue;
    }

    occurrences.push({
      bill,

      dueDate,
    });
  }

  // Match in due-date order.
  occurrences.sort((first, second) => first.dueDate - second.dueDate);

  // ====================================================
  // MATCH PAYMENTS
  // ====================================================

  for (const occurrence of occurrences) {
    const { bill, dueDate } = occurrence;

    const amountCents = toCents(bill.expectedAmount);

    totalExpectedCents += amountCents;

    if (bill.amountType === "FIXED") {
      fixedCents += amountCents;
    } else {
      variableCents += amountCents;
    }

    if (bill.autoPay) {
      autoPayCents += amountCents;
    }

    const matchedTransaction = findMatchedTransaction(
      bill,
      dueDate,
      transactions,
      claimedTransactionIds,
    );

    const isPaid = Boolean(matchedTransaction);

    if (isPaid) {
      claimedTransactionIds.add(matchedTransaction.id);

      paidExpectedCents += amountCents;

      matchedTransactionCents += toCents(matchedTransaction.amount);

      paidBillCount += 1;
    } else {
      outstandingCents += amountCents;

      outstandingBillCount += 1;

      if (bill.autoPay) {
        outstandingAutoPayCents += amountCents;
      }
    }

    dueBills.push({
      ...mapBill(bill),

      dueDate,

      paymentStatus: isPaid ? "PAID" : "OUTSTANDING",

      paid: isPaid,

      paidAmount: isPaid ? matchedTransaction.amount.toString() : "0.00",

      outstandingAmount: isPaid ? "0.00" : formatMoney(amountCents),

      matchedTransaction: mapMatchedTransaction(matchedTransaction),
    });
  }

  dueBills.sort(
    (first, second) => new Date(first.dueDate) - new Date(second.dueDate),
  );

  return {
    period: {
      year,

      month,
    },

    billCount: dueBills.length,

    paidBillCount,

    outstandingBillCount,

    totalExpected: formatMoney(totalExpectedCents),

    // Expected commitments already satisfied.
    paidExpectedTotal: formatMoney(paidExpectedCents),

    // Actual matching transaction money.
    matchedTransactionTotal: formatMoney(matchedTransactionCents),

    // Important for current cash position.
    outstandingTotal: formatMoney(outstandingCents),

    fixedBills: formatMoney(fixedCents),

    variableBills: formatMoney(variableCents),

    autoPayTotal: formatMoney(autoPayCents),

    outstandingAutoPayTotal: formatMoney(outstandingAutoPayCents),

    bills: dueBills,

    matchingVersion: "BILL_MATCH_V1",
  };
};

// UPDATE

const updateBill = async (workspaceId, billId, billData) => {
  const existing = await billRepository.findById(workspaceId, billId);

  if (!existing) {
    const error = new Error("Bill not found.");

    error.statusCode = 404;

    throw error;
  }

  await validateReferences(workspaceId, billData);

  const startDate = billData.startDate ?? existing.startDate;

  const endDate =
    billData.endDate !== undefined ? billData.endDate : existing.endDate;

  if (endDate && endDate < startDate) {
    const error = new Error("End date cannot be before start date.");

    error.statusCode = 400;

    throw error;
  }

  const bill = await billRepository.update(workspaceId, billId, billData);

  return mapBill(bill);
};

// ACTIVE

const setBillActive = async (workspaceId, billId, isActive) => {
  const bill = await billRepository.setActive(workspaceId, billId, isActive);

  if (!bill) {
    const error = new Error("Bill not found.");

    error.statusCode = 404;

    throw error;
  }

  return mapBill(bill);
};

// ARCHIVE

const archiveBill = async (workspaceId, billId) => {
  const bill = await billRepository.archive(workspaceId, billId);

  if (!bill) {
    const error = new Error("Bill not found.");

    error.statusCode = 404;

    throw error;
  }

  return {
    id: bill.id,

    isActive: false,
  };
};

// EXPORT

const billService = {
  createBill,

  // Used by one-click recurring Suggestions.
  resolveSuggestedBill,

  getBills,

  getActiveBills,

  getBill,

  getMonthlyBills,

  updateBill,

  setBillActive,

  archiveBill,
};

export default billService;
