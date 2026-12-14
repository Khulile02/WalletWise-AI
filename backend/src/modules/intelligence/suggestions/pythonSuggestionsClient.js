// WALLETWISE PYTHON SUGGESTIONS CLIENT
//
// Bridge:
//
// Node.js WalletWise backend
//          ↓ HTTP
// Python FastAPI suggestion service
//
// Default Python service:
//
// http://127.0.0.1:8000
//
// Endpoint:
//
// POST /suggestions
//
// IMPORTANT:
//
// Python detects recurring transaction patterns and
// returns evidence.
//
// Node remains the financial authority.

// CONFIGURATION

const DEFAULT_BASE_URL = "http://127.0.0.1:8000";

const DEFAULT_TIMEOUT_MS = 5000;

// SUGGESTION SERVICE ERROR
//
// Gives Python-service failures a predictable shape for
// the WalletWise Node error handlers.

export class SuggestionServiceError extends Error {
  constructor(message, statusCode, details = undefined) {
    super(message);

    this.name = "SuggestionServiceError";

    this.statusCode = statusCode;

    this.code = "SUGGESTION_SERVICE_ERROR";

    this.details = details;
  }
}

// OBJECT CHECK
//
// JavaScript arrays are objects too, so this helper
// specifically checks for a normal object.

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

// FINITE NUMBER CHECK

function isFiniteNumber(value) {
  return typeof value === "number" && Number.isFinite(value);
}

// OPTIONAL STRING

function isOptionalString(value) {
  return value === null || value === undefined || typeof value === "string";
}

// OPTIONAL FINITE NUMBER

function isOptionalFiniteNumber(value) {
  return value === null || value === undefined || isFiniteNumber(value);
}

// OPTIONAL INTEGER

function isOptionalInteger(value) {
  return value === null || value === undefined || Number.isInteger(value);
}

// RATIO
//
// Used for:
// - confidence
// - pattern coverage
// - monthly-gap ratio
//
// Valid:
//
// 0 → 1

function isRatio(value) {
  return isFiniteNumber(value) && value >= 0 && value <= 1;
}

// OPTIONAL RATIO

function isOptionalRatio(value) {
  return value === null || value === undefined || isRatio(value);
}

// BUILD PYTHON URL
//
// Example:
//
// PYTHON_SUGGESTIONS_URL
//
// http://127.0.0.1:8000
//
// becomes:
//
// http://127.0.0.1:8000/suggestions

function getSuggestionsUrl(baseUrl) {
  let url;

  try {
    url = new URL(baseUrl);
  } catch {
    throw new Error("PYTHON_SUGGESTIONS_URL must be an absolute HTTP(S) URL.");
  }

  // Only allow HTTP / HTTPS.
  if (!["http:", "https:"].includes(url.protocol)) {
    throw new Error("PYTHON_SUGGESTIONS_URL must use HTTP or HTTPS.");
  }

  // Do not allow embedded credentials.
  if (url.username || url.password) {
    throw new Error("PYTHON_SUGGESTIONS_URL must not contain credentials.");
  }

  // Do not allow query strings or fragments.
  if (url.search || url.hash) {
    throw new Error(
      "PYTHON_SUGGESTIONS_URL must not contain a query or fragment.",
    );
  }

  // Remove trailing slash and append endpoint.
  url.pathname = `${url.pathname.replace(/\/+$/, "")}/suggestions`;

  return url.toString();
}

// TIMEOUT
//
// Node must never wait indefinitely for Python.

function getTimeoutMs(value) {
  const timeoutMs = Number(value);

  if (
    !Number.isSafeInteger(timeoutMs) ||
    timeoutMs < 1 ||
    timeoutMs > 2_147_483_647
  ) {
    throw new Error(
      "PYTHON_SUGGESTIONS_TIMEOUT_MS must be a positive integer.",
    );
  }

  return timeoutMs;
}

// PYTHON VALIDATION DETAILS
//
// FastAPI / Pydantic normally returns:
//
// {
//   "detail": [
//     {
//       "loc": ["body", "transactions", 0, "amount"],
//       "msg": "Input should be a valid number"
//     }
//   ]
// }
//
// Only safe information is propagated.
//
// Never expose the user's original transaction payload.

function validationDetails(payload) {
  // ----------------------------------------------------
  // FastAPI HTTPException string
  // ----------------------------------------------------

  if (typeof payload?.detail === "string") {
    return [
      {
        field: "request",

        message: payload.detail.slice(0, 300),
      },
    ];
  }

  // ----------------------------------------------------
  // Pydantic validation array
  // ----------------------------------------------------

  if (!Array.isArray(payload?.detail)) {
    return undefined;
  }

  return payload.detail.slice(0, 20).map((error) => ({
    field: Array.isArray(error?.loc)
      ? error.loc
          .filter(
            (part) => typeof part === "string" || typeof part === "number",
          )
          .join(".")
      : "request",

    message:
      typeof error?.msg === "string"
        ? error.msg.slice(0, 300)
        : "Invalid value.",
  }));
}

// VALIDATE TRANSACTION IDS
//
// IDs are optional at the request boundary because the
// legacy endpoint may still send transactions without
// canonical WalletWise IDs.
//
// Python always returns an array.
//
// Therefore:
//
// []                          valid
//
// ["transaction-id-1", ...]   valid

function isTransactionIdList(value) {
  if (!Array.isArray(value)) {
    return false;
  }

  return value.every(
    (transactionId) =>
      typeof transactionId === "string" && transactionId.trim().length > 0,
  );
}

// VALIDATE PYTHON EVIDENCE
//
// Evidence is useful context.
//
// It is NOT financial authority.
//
// The Node financial domains still decide whether a
// resulting action is safe and valid.

function isSuggestionEvidence(evidence) {
  if (!isRecord(evidence)) {
    return false;
  }

  // ----------------------------------------------------
  // OCCURRENCE COUNT
  // ----------------------------------------------------

  if (
    !Number.isInteger(evidence.occurrenceCount) ||
    evidence.occurrenceCount < 3
  ) {
    return false;
  }

  // ----------------------------------------------------
  // OBSERVED / MATCHING DATES
  // ----------------------------------------------------

  if (
    evidence.observedDateCount !== null &&
    evidence.observedDateCount !== undefined &&
    (!Number.isInteger(evidence.observedDateCount) ||
      evidence.observedDateCount < 0)
  ) {
    return false;
  }

  if (
    evidence.matchingDateCount !== null &&
    evidence.matchingDateCount !== undefined &&
    (!Number.isInteger(evidence.matchingDateCount) ||
      evidence.matchingDateCount < 0)
  ) {
    return false;
  }

  // ----------------------------------------------------
  // BILLING DAY
  // ----------------------------------------------------

  if (
    evidence.billingDay !== null &&
    evidence.billingDay !== undefined &&
    (!Number.isInteger(evidence.billingDay) ||
      evidence.billingDay < 1 ||
      evidence.billingDay > 31)
  ) {
    return false;
  }

  // ----------------------------------------------------
  // PATTERN RATIOS
  // ----------------------------------------------------

  if (!isOptionalRatio(evidence.patternCoverage)) {
    return false;
  }

  if (!isOptionalRatio(evidence.monthlyGapRatio)) {
    return false;
  }

  // ----------------------------------------------------
  // INTERVAL STATISTICS
  // ----------------------------------------------------

  if (
    !isOptionalFiniteNumber(evidence.averageIntervalDays) ||
    (isFiniteNumber(evidence.averageIntervalDays) &&
      evidence.averageIntervalDays < 0)
  ) {
    return false;
  }

  if (
    !isOptionalFiniteNumber(evidence.intervalStdDevDays) ||
    (isFiniteNumber(evidence.intervalStdDevDays) &&
      evidence.intervalStdDevDays < 0)
  ) {
    return false;
  }

  if (
    !isOptionalFiniteNumber(evidence.matchingAverageIntervalDays) ||
    (isFiniteNumber(evidence.matchingAverageIntervalDays) &&
      evidence.matchingAverageIntervalDays < 0)
  ) {
    return false;
  }

  if (
    !isOptionalFiniteNumber(evidence.matchingIntervalStdDevDays) ||
    (isFiniteNumber(evidence.matchingIntervalStdDevDays) &&
      evidence.matchingIntervalStdDevDays < 0)
  ) {
    return false;
  }

  // ----------------------------------------------------
  // AMOUNT STATISTICS
  // ----------------------------------------------------

  if (!isFiniteNumber(evidence.averageAmount) || evidence.averageAmount < 0) {
    return false;
  }

  if (!isFiniteNumber(evidence.minimumAmount) || evidence.minimumAmount < 0) {
    return false;
  }

  if (!isFiniteNumber(evidence.maximumAmount) || evidence.maximumAmount < 0) {
    return false;
  }

  if (!isFiniteNumber(evidence.amountStdDev) || evidence.amountStdDev < 0) {
    return false;
  }

  if (
    !isFiniteNumber(evidence.amountVariancePercentage) ||
    evidence.amountVariancePercentage < 0
  ) {
    return false;
  }

  if (
    !isFiniteNumber(evidence.amountMaxDeviationPercentage) ||
    evidence.amountMaxDeviationPercentage < 0
  ) {
    return false;
  }

  if (typeof evidence.isAmountConsistent !== "boolean") {
    return false;
  }

  // ----------------------------------------------------
  // LAST SEEN DATE
  // ----------------------------------------------------

  if (!isOptionalString(evidence.lastSeenDate)) {
    return false;
  }

  // ----------------------------------------------------
  // CANONICAL TRANSACTION EVIDENCE
  // ----------------------------------------------------

  if (!isTransactionIdList(evidence.transactionIds)) {
    return false;
  }

  return true;
}

// VALIDATE ONE PYTHON SUGGESTION

function isPythonSuggestion(suggestion) {
  if (!isRecord(suggestion)) {
    return false;
  }

  // ====================================================
  // TYPE
  // ====================================================

  if (suggestion.type !== "RECURRING_PAYMENT") {
    return false;
  }

  // ====================================================
  // MERCHANT
  // ====================================================

  if (
    typeof suggestion.merchant !== "string" ||
    suggestion.merchant.trim().length === 0
  ) {
    return false;
  }

  if (
    typeof suggestion.merchantKey !== "string" ||
    suggestion.merchantKey.trim().length === 0
  ) {
    return false;
  }

  // ====================================================
  // EXPECTED AMOUNT
  // ====================================================

  if (
    !isFiniteNumber(suggestion.expectedAmount) ||
    suggestion.expectedAmount <= 0
  ) {
    return false;
  }

  // ====================================================
  // AMOUNT TYPE
  // ====================================================

  if (!["FIXED", "VARIABLE"].includes(suggestion.amountType)) {
    return false;
  }

  // ====================================================
  // FREQUENCY
  //
  // Python now returns only well-supported MONTHLY
  // recurring-payment candidates.
  // ====================================================

  if (suggestion.frequency !== "MONTHLY") {
    return false;
  }

  // ====================================================
  // NEXT DATE
  // ====================================================

  if (!isOptionalString(suggestion.predictedNextDate)) {
    return false;
  }

  // ====================================================
  // DAYS UNTIL DUE
  //
  // Negative values are intentionally permitted.
  //
  // Example:
  //
  // -2 means the predicted payment date was two days ago.
  // ====================================================

  if (!isOptionalInteger(suggestion.daysUntilDue)) {
    return false;
  }

  // ====================================================
  // CONFIDENCE
  // ====================================================

  if (!isRatio(suggestion.confidence)) {
    return false;
  }

  if (
    !["STRONG", "GOOD", "POSSIBLE", "LOW"].includes(suggestion.confidenceLevel)
  ) {
    return false;
  }

  // ====================================================
  // SCORE
  // ====================================================

  if (
    !Number.isInteger(suggestion.score) ||
    suggestion.score < 0 ||
    suggestion.score > 100
  ) {
    return false;
  }

  // ====================================================
  // REASON
  // ====================================================

  if (
    typeof suggestion.reason !== "string" ||
    suggestion.reason.trim().length === 0
  ) {
    return false;
  }

  // ====================================================
  // EVIDENCE
  // ====================================================

  if (!isSuggestionEvidence(suggestion.evidence)) {
    return false;
  }

  // ====================================================
  // BACKWARD-COMPATIBILITY FIELDS
  //
  // Keep these temporarily because older WalletWise Node
  // code may still use them.
  // ====================================================

  if (
    !Number.isInteger(suggestion.occurrenceCount) ||
    suggestion.occurrenceCount < 3
  ) {
    return false;
  }

  if (
    !isFiniteNumber(suggestion.suggestedAmount) ||
    suggestion.suggestedAmount <= 0
  ) {
    return false;
  }

  if (!isOptionalString(suggestion.lastSeen)) {
    return false;
  }

  if (
    !isOptionalFiniteNumber(suggestion.averageIntervalDays) ||
    (isFiniteNumber(suggestion.averageIntervalDays) &&
      suggestion.averageIntervalDays < 0)
  ) {
    return false;
  }

  return true;
}

// VALIDATE PYTHON RESPONSE
//
// Never blindly trust another service.
//
// Python belongs to WalletWise, but Node still validates
// the HTTP contract before accepting its output.
//
// Expected:
//
// {
//   success: true,
//   data: {
//     count: 1,
//     suggestions: [...]
//   }
// }

function isSuggestionResponse(payload) {
  if (
    !isRecord(payload) ||
    payload.success !== true ||
    !isRecord(payload.data) ||
    !Number.isInteger(payload.data.count) ||
    payload.data.count < 0 ||
    !Array.isArray(payload.data.suggestions) ||
    payload.data.count !== payload.data.suggestions.length
  ) {
    return false;
  }

  return payload.data.suggestions.every(isPythonSuggestion);
}

// CREATE PYTHON SUGGESTIONS CLIENT
//
// Factory:
//
// const getPythonSuggestions =
//   createPythonSuggestionsClient();
//
// Then:
//
// await getPythonSuggestions({
//   transactions,
//   referenceDate,
// });

export function createPythonSuggestionsClient({
  baseUrl = process.env.PYTHON_SUGGESTIONS_URL ?? DEFAULT_BASE_URL,

  timeoutMs = process.env.PYTHON_SUGGESTIONS_TIMEOUT_MS ?? DEFAULT_TIMEOUT_MS,

  // Modern Node provides fetch().
  //
  // Injectable for testing.
  fetchImpl = globalThis.fetch,
} = {}) {
  // ====================================================
  // CONFIGURE ENDPOINT
  // ====================================================

  const url = getSuggestionsUrl(baseUrl);

  const requestTimeoutMs = getTimeoutMs(timeoutMs);

  if (typeof fetchImpl !== "function") {
    throw new Error(
      "This client requires a Node.js version with built-in fetch.",
    );
  }

  // ====================================================
  // RETURN CLIENT FUNCTION
  // ====================================================

  return async function getPythonSuggestions({
    transactions,
    referenceDate,
  } = {}) {
    // ==================================================
    // CREATE JSON BODY
    // ==================================================

    let requestBody;

    try {
      requestBody = JSON.stringify({
        transactions,

        referenceDate,
      });
    } catch {
      throw new SuggestionServiceError(
        "The suggestion request must contain JSON-compatible values.",
        400,
      );
    }

    // ==================================================
    // ABORT CONTROLLER
    //
    // Prevent WalletWise from hanging indefinitely if
    // Python does not respond.
    // ==================================================

    const controller = new AbortController();

    const timeout = setTimeout(() => {
      controller.abort();
    }, requestTimeoutMs);

    try {
      // =================================================
      // CALL PYTHON
      // =================================================

      const response = await fetchImpl(url, {
        method: "POST",

        headers: {
          "Content-Type": "application/json",

          Accept: "application/json",
        },

        body: requestBody,

        signal: controller.signal,

        // Do not follow redirects.
        //
        // A redirect could accidentally forward
        // financial transaction data elsewhere.
        redirect: "error",
      });

      // =================================================
      // READ RESPONSE
      // =================================================

      const responseText = await response.text();

      let payload;

      try {
        payload = JSON.parse(responseText);
      } catch {
        throw new SuggestionServiceError(
          "The suggestion service returned an unreadable response.",
          502,
        );
      }

      // =================================================
      // PYTHON RETURNED AN ERROR
      // =================================================

      if (!response.ok) {
        // ----------------------------------------------
        // VALIDATION ERRORS
        //
        // 400:
        // Python engine validation
        //
        // 422:
        // FastAPI / Pydantic request validation
        // ----------------------------------------------

        if (response.status === 400 || response.status === 422) {
          throw new SuggestionServiceError(
            "The suggestion service rejected the transaction data.",

            response.status,

            validationDetails(payload),
          );
        }

        // ----------------------------------------------
        // OTHER PYTHON ERROR
        // ----------------------------------------------

        throw new SuggestionServiceError(
          "The suggestion service could not complete the request.",
          502,
        );
      }

      // =================================================
      // RESPONSE CONTRACT
      // =================================================

      if (!isSuggestionResponse(payload)) {
        throw new SuggestionServiceError(
          "The suggestion service returned an unexpected response format.",
          502,
        );
      }

      // =================================================
      // SUCCESS
      //
      // Preserve Python's response envelope:
      //
      // {
      //   success: true,
      //   data: {
      //     count,
      //     suggestions
      //   }
      // }
      // =================================================

      return payload;
    } catch (error) {
      // =================================================
      // TIMEOUT
      // =================================================

      if (controller.signal.aborted) {
        throw new SuggestionServiceError(
          "The suggestion service took too long to respond.",
          504,
        );
      }

      // =================================================
      // CONTROLLED WALLETWISE ERROR
      // =================================================

      if (error instanceof SuggestionServiceError) {
        throw error;
      }

      // =================================================
      // NETWORK FAILURE
      //
      // Examples:
      //
      // - Python not running
      // - connection refused
      // - DNS failure
      // - socket failure
      // =================================================

      throw new SuggestionServiceError(
        "The suggestion service is currently unavailable.",
        502,
      );
    } finally {
      clearTimeout(timeout);
    }
  };
}
