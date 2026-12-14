import {
  getGroqClient,
  getCoachModel,
  getCoachReasoningEffort,
} from "../../../config/groq.js";

import { WALLETWISE_COACH_SYSTEM_PROMPT } from "./coach.prompt.js";

import { buildCoachQueryPlan } from "./coach.queryPlanner.js";

import coachContextService from "./coach.context.service.js";

import coachCalculationService from "./coach.calculation.service.js";

import { validateFinancialClaims } from "./coach.numericGuard.js";

import { validateSemanticClaims } from "./coach.semanticGuard.js";

// LIMITS

const MAX_ANSWER_WORDS = 350;

const NORMAL_MAX_TOKENS = 520;

const DETAILED_MAX_TOKENS = 700;

const MAX_HISTORY_MESSAGES = 6;

const MAX_HISTORY_CHARACTERS = 800;

// HISTORY

const compactHistory = (history) => {
  return (history ?? []).slice(-MAX_HISTORY_MESSAGES).map((item) => ({
    role: item.role,

    content: String(item.content ?? "").slice(0, MAX_HISTORY_CHARACTERS),
  }));
};

// BUILD MESSAGES

const buildMessages = ({ message, history, context }) => {
  const messages = [
    {
      role: "system",

      content: WALLETWISE_COACH_SYSTEM_PROMPT,
    },
  ];

  for (const historyItem of compactHistory(history)) {
    messages.push(historyItem);
  }

  messages.push({
    role: "user",

    content: `
QUESTION

${message}

VERIFIED WALLETWISE CONTEXT

${JSON.stringify(context)}

If VERIFIED WALLETWISE CONTEXT includes user.displayName, you may use that verified name naturally when it improves the response. Do not force the name into every answer and do not invent or infer any other identity details.

Answer the question using only verified WalletWise context.
`,
  });

  return messages;
};

// PROVIDER ERROR DETAILS

const getProviderCode = (error) => {
  return error?.error?.error?.code ?? error?.error?.code ?? error?.code ?? null;
};

const getProviderMessage = (error) => {
  return (
    error?.error?.error?.message ??
    error?.error?.message ??
    error?.message ??
    ""
  );
};

// REQUEST TOO LARGE

const isRequestTooLargeError = (error) => {
  const code = getProviderCode(error);

  const message = getProviderMessage(error);

  return (
    code === "rate_limit_exceeded" &&
    /request too large|tokens per minute|tpm/i.test(message)
  );
};

// NORMALIZE GROQ ERROR

const normalizeGroqError = (error) => {
  const providerCode = getProviderCode(error);

  const providerMessage = getProviderMessage(error);

  if (isRequestTooLargeError(error)) {
    const serviceError = new Error(
      "WalletWise Coach request is too large for the current AI provider limit.",
    );

    serviceError.statusCode = 413;

    return serviceError;
  }

  if (error?.status === 429 || providerCode === "rate_limit_exceeded") {
    const serviceError = new Error(
      "WalletWise Coach is temporarily busy. Please try again shortly.",
    );

    serviceError.statusCode = 503;

    return serviceError;
  }

  if (error?.status === 401 || error?.status === 403) {
    const serviceError = new Error(
      "WalletWise Coach AI configuration is invalid.",
    );

    serviceError.statusCode = 503;

    return serviceError;
  }

  console.error("Unhandled Groq provider message:", providerMessage);

  const serviceError = new Error(
    "WalletWise Coach is temporarily unavailable.",
  );

  serviceError.statusCode = 502;

  return serviceError;
};

// CALL GROQ

const callGroq = async ({
  client,
  model,
  reasoningEffort,
  messages,
  maxTokens,
}) => {
  return client.chat.completions.create({
    model,

    messages,

    reasoning_effort: reasoningEffort,

    reasoning_format: "hidden",

    temperature: 0.1,

    max_completion_tokens: maxTokens,

    stream: false,
  });
};

// EXTRACT ANSWER

const extractAnswer = (completion) => {
  return completion?.choices?.[0]?.message?.content?.trim() ?? "";
};

// NORMALIZE USER-FACING TERMINOLOGY
//
// This runs BEFORE the semantic guard.
//
// It converts known internal field-style wording into
// user-facing language instead of forcing the guard to
// delete an otherwise valid line.
//
// IMPORTANT:
//
// This does not make unsupported claims safe.
//
// Example:
//
// "AutoPay = true"
//
// becomes:
//
// "configured for AutoPay"
//
// But:
//
// "it was paid automatically"
//
// is still evaluated separately by the semantic guard.

const normalizeCoachTerminology = (answer) => {
  return (
    String(answer ?? "")
      // --------------------------------------------------
      // AUTOPAY
      // --------------------------------------------------

      .replace(/\bAutoPay\s*=\s*true\b/gi, "configured for AutoPay")
      .replace(/\bAutoPay\s*:\s*true\b/gi, "configured for AutoPay")
      .replace(/\bAutoPay\s+is\s+true\b/gi, "configured for AutoPay")
      .replace(/\bAutoPay\s*=\s*false\b/gi, "not configured for AutoPay")
      .replace(/\bAutoPay\s*:\s*false\b/gi, "not configured for AutoPay")
      .replace(/\bAutoPay\s+is\s+false\b/gi, "not configured for AutoPay")

      // --------------------------------------------------
      // BILL PAYMENT STATUS
      // --------------------------------------------------

      .replace(
        /\bpaymentStatus\s*(?:=|:|\bis\b)\s*PAID\b/gi,
        "WalletWise matched the bill as paid",
      )
      .replace(
        /\bpaymentStatus\s*(?:=|:|\bis\b)\s*UNPAID\b/gi,
        "WalletWise has not matched the bill as paid",
      )
      .replace(
        /\bpaymentStatus\s*(?:=|:|\bis\b)\s*OUTSTANDING\b/gi,
        "WalletWise shows the bill as outstanding",
      )

      // --------------------------------------------------
      // SIMPLE INTERNAL LABELS
      // --------------------------------------------------

      .replace(/\bplannedMonthlyPayment\b/gi, "planned monthly payment")
      .replace(/\bcurrentAmount\b/gi, "current amount")
      .replace(
        /\brequiredMonthlyContribution\b/gi,
        "required monthly contribution",
      )
      .replace(
        /\bprojectedAfterContribution\b/gi,
        "projected amount after contribution",
      )
      .replace(/\bprojectedProgressPercentage\b/gi, "projected progress")
      .replace(/\bforecastStatus\b/gi, "forecast status")
      .replace(
        /\btotalPlannedMonthlyPayment\b/gi,
        "total planned monthly payment",
      )
      .replace(/\badjustedProjectedAmount\b/gi, "adjusted projected amount")
      .replace(/\bbaseProjectedAmount\b/gi, "base projected amount")
      .replace(/\bspentSoFarAmount\b/gi, "amount spent so far")
      .replace(/\bprojectedOverspendAmount\b/gi, "projected overspend")
      .replace(/\bprojectedRemainingAmount\b/gi, "projected remaining amount")
  );
};

// WORD COUNT

const countWords = (text) => {
  const cleaned = String(text ?? "").trim();

  if (!cleaned) {
    return 0;
  }

  return cleaned.split(/\s+/).filter(Boolean).length;
};

// HARD WORD LIMIT

const enforceWordLimit = (answer, maxWords = MAX_ANSWER_WORDS) => {
  const source = String(answer ?? "").trim();

  if (countWords(source) <= maxWords) {
    return source;
  }

  const words = source.split(/\s+/);

  const shortened = words.slice(0, maxWords).join(" ");

  const endings = [
    shortened.lastIndexOf("."),
    shortened.lastIndexOf("?"),
    shortened.lastIndexOf("!"),
  ];

  const lastEnd = Math.max(...endings);

  if (lastEnd > shortened.length * 0.6) {
    return shortened.slice(0, lastEnd + 1).trim();
  }

  return `${shortened.trim()}…`;
};

// LINE HELPERS

const getIndent = (line) => {
  const match = String(line).match(/^(\s*)/);

  return match?.[1]?.length ?? 0;
};

const isNumberedLine = (line) => {
  return /^\s*\d+\.\s+/.test(line);
};

const isBulletLine = (line) => {
  return /^\s*[-*+]\s+/.test(line);
};

// HEADING
//
// Supports:
//
// ## Heading
// **Heading**
// __Heading__

const isHeading = (line) => {
  const source = String(line ?? "");

  return (
    /^\s*#{1,6}\s+/.test(source) ||
    /^\s*\*\*[^*]+\*\*\s*:?\s*$/.test(source) ||
    /^\s*__[^_]+__\s*:?\s*$/.test(source)
  );
};

// VALIDATE LINE

const validateLine = (line, context) => {
  const numeric = validateFinancialClaims(line, context);

  const semantic = validateSemanticClaims(line, context);

  return {
    valid: numeric.valid && semantic.valid,

    numeric,

    semantic,
  };
};

// UNIQUE CLAIMS

const uniqueClaims = (claims) => {
  const result = [];

  const seen = new Set();

  for (const claim of claims) {
    const key = claim.code
      ? `${claim.code}:${claim.line ?? ""}`
      : `${claim.type}:${claim.value}`;

    if (seen.has(key)) {
      continue;
    }

    seen.add(key);

    result.push(claim);
  }

  return result;
};

// SANITIZE

const sanitizeAnswer = (answer, context) => {
  const lines = String(answer ?? "").split(/\r?\n/);

  const kept = [];

  const numericClaims = [];

  const semanticClaims = [];

  let removedLineCount = 0;

  let skipChildrenOfIndent = null;

  for (const line of lines) {
    const trimmed = line.trim();

    const indent = getIndent(line);

    if (skipChildrenOfIndent !== null) {
      if (!trimmed) {
        continue;
      }

      if (indent > skipChildrenOfIndent) {
        removedLineCount += 1;

        continue;
      }

      skipChildrenOfIndent = null;
    }

    if (!trimmed) {
      kept.push("");

      continue;
    }

    const validation = validateLine(line, context);

    if (validation.valid) {
      kept.push(line);

      continue;
    }

    removedLineCount += 1;

    if (!validation.numeric.valid) {
      numericClaims.push(...validation.numeric.unsupported);
    }

    if (!validation.semantic.valid) {
      semanticClaims.push(...validation.semantic.unsupported);
    }

    if (isNumberedLine(line) || isBulletLine(line)) {
      skipChildrenOfIndent = indent;
    }
  }

  return {
    answer: kept.join("\n"),

    removedLineCount,

    numericClaims: uniqueClaims(numericClaims),

    semanticClaims: uniqueClaims(semanticClaims),
  };
};

// RENUMBER ORDERED LISTS

const renumberOrderedLists = (text) => {
  const lines = String(text ?? "").split(/\r?\n/);

  const counters = new Map();

  const output = [];

  for (const line of lines) {
    if (isHeading(line)) {
      counters.clear();

      output.push(line);

      continue;
    }

    const match = line.match(/^(\s*)\d+\.\s+(.*)$/);

    if (match) {
      const indent = match[1].length;

      const previous = counters.get(indent) ?? 0;

      const next = previous + 1;

      counters.set(indent, next);

      output.push(`${match[1]}${next}. ${match[2]}`);

      continue;
    }

    if (line.trim() && getIndent(line) === 0 && !isBulletLine(line)) {
      counters.clear();
    }

    output.push(line);
  }

  return output.join("\n");
};

// REMOVE EMPTY HEADINGS

const removeEmptyHeadings = (text) => {
  const lines = String(text ?? "").split(/\r?\n/);

  const result = [];

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];

    if (!isHeading(line)) {
      result.push(line);

      continue;
    }

    let next = index + 1;

    while (next < lines.length && !lines[next].trim()) {
      next += 1;
    }

    if (next >= lines.length || isHeading(lines[next])) {
      continue;
    }

    result.push(line);
  }

  return result.join("\n");
};

// CLEAN FORMAT

const cleanupAnswerFormatting = (answer) => {
  let cleaned = String(answer ?? "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  cleaned = removeEmptyHeadings(cleaned);

  cleaned = renumberOrderedLists(cleaned);

  cleaned = cleaned.replace(/\n{3,}/g, "\n\n").trim();

  return cleaned;
};

// FINAL VALIDATION

const validateFinalAnswer = (answer, context) => {
  const numeric = validateFinancialClaims(answer, context);

  const semantic = validateSemanticClaims(answer, context);

  return {
    valid: numeric.valid && semantic.valid,

    numeric,

    semantic,
  };
};

// FORMAT RAND

const formatRand = (value) => {
  const number = Number(value);

  if (!Number.isFinite(number)) {
    return `R${value}`;
  }

  return `R${number.toLocaleString("en-ZA", {
    minimumFractionDigits: 2,

    maximumFractionDigits: 2,
  })}`;
};

// VERIFIED FALLBACK

const buildVerifiedFallback = (context) => {
  const calculations = context.calculations ?? [];

  if (calculations.length > 0) {
    const fact = calculations[0];

    if (fact.amount) {
      return `${fact.meaning} WalletWise calculated ${formatRand(
        fact.amount,
      )}.`;
    }

    if (fact.overallOverByAmount) {
      return `WalletWise calculated a category-budget overrun of ${formatRand(
        fact.overallOverByAmount,
      )}.`;
    }
  }

  const focusedGoal = context?.goals?.items?.[0];

  if (focusedGoal) {
    let answer =
      `${focusedGoal.name}: ` +
      `${formatRand(focusedGoal.currentAmount)} saved toward ` +
      `${formatRand(focusedGoal.targetAmount)}.`;

    if (
      focusedGoal.progressPercentage !== undefined &&
      focusedGoal.progressPercentage !== null
    ) {
      answer += ` Progress is ${focusedGoal.progressPercentage}%.`;
    }

    return answer;
  }

  const focusedBill = context?.bills?.items?.[0];

  if (focusedBill) {
    if (focusedBill.paymentStatus === "PAID") {
      let answer = `${focusedBill.name} is matched as paid.`;

      if (
        focusedBill.paidAmount !== null &&
        focusedBill.paidAmount !== undefined
      ) {
        answer +=
          ` WalletWise matched ${formatRand(
            focusedBill.paidAmount,
          )} against the scheduled ` +
          `${formatRand(focusedBill.expectedAmount)} bill.`;
      }

      if (focusedBill.autoPay === true) {
        answer +=
          " It is configured for AutoPay, but WalletWise cannot confirm from that alone that this specific payment was executed automatically.";
      }

      return answer;
    }

    return (
      `${focusedBill.name} has a scheduled amount of ` +
      `${formatRand(focusedBill.expectedAmount)}. ` +
      "WalletWise does not currently show it as matched paid."
    );
  }

  const focusedMerchant = context?.merchantAnalytics?.merchants?.[0];

  if (focusedMerchant) {
    return (
      `You spent ${formatRand(focusedMerchant.amount)} at ` +
      `${focusedMerchant.merchant} in the selected month.`
    );
  }

  if (context?.scenario?.impact) {
    return (
      `WalletWise calculated the scenario impact as ${context.scenario.impact}. ` +
      "The scenario is hypothetical and does not change your actual financial records."
    );
  }

  if (context?.monthlySummary?.totalSpending) {
    return `Total spending for the selected month is ${formatRand(
      context.monthlySummary.totalSpending,
    )}.`;
  }

  return "WalletWise does not currently have enough verified information to answer that question safely.";
};

// ASK COACH

const askCoach = async (workspaceId, coachData, authenticatedUser = {}) => {
  const {
    message,

    year,

    month,

    history = [],

    scenario: scenarioRequest,
  } = coachData;

  // ====================================================
  // TRUSTED USER IDENTITY
  //
  // Comes from authenticated backend context.
  //
  // Never read displayName from coachData / req.body.
  //
  // We deliberately expose only displayName to the LLM,
  // not the internal User ID.
  // ====================================================

  const displayName =
    String(authenticatedUser?.displayName ?? "").trim() || null;

  // ====================================================
  // QUERY PLAN
  // ====================================================

  const initialQueryPlan = buildCoachQueryPlan({
    message,

    fallbackYear: year,

    fallbackMonth: month,
  });

  console.log(
    "COACH INITIAL QUERY PLAN",

    JSON.stringify(initialQueryPlan, null, 2),
  );

  // ====================================================
  // CONTEXT
  // ====================================================

  const { queryPlan, context } = await coachContextService.buildContext({
    workspaceId,

    message,

    queryPlan: initialQueryPlan,

    scenarioRequest,
  });

  // ----------------------------------------------------
  // TRUSTED USER PROFILE
  //
  // This becomes part of VERIFIED WALLETWISE CONTEXT.
  // ----------------------------------------------------

  context.user = {
    displayName,
  };

  console.log(
    "COACH RESOLVED QUERY PLAN",

    JSON.stringify(queryPlan, null, 2),
  );

  console.log(
    "COACH CONTEXT AVAILABILITY",

    JSON.stringify(context.availability, null, 2),
  );

  // ====================================================
  // DETERMINISTIC CALCULATIONS
  // ====================================================

  const calculations = coachCalculationService.calculate({
    message,

    queryPlan,

    context,
  });

  context.calculations = calculations;

  console.log(
    "COACH CALCULATIONS",

    JSON.stringify(calculations, null, 2),
  );

  // ====================================================
  // GROQ
  // ====================================================

  const client = getGroqClient();

  const model = getCoachModel();

  const reasoningEffort = getCoachReasoningEffort();

  const maxTokens =
    queryPlan.detailedResponse || context.scenario
      ? DETAILED_MAX_TOKENS
      : NORMAL_MAX_TOKENS;

  let messages = buildMessages({
    message,

    history,

    context,
  });

  let completion;

  let usedReducedContext = false;

  try {
    completion = await callGroq({
      client,

      model,

      reasoningEffort,

      messages,

      maxTokens,
    });
  } catch (error) {
    // ================================================
    // TOKEN-LIMIT RETRY
    // ================================================

    if (!isRequestTooLargeError(error)) {
      console.error("Groq Coach error:", error);

      throw normalizeGroqError(error);
    }

    console.warn(
      "WalletWise Coach context exceeded provider token limit. Retrying with reduced context.",
    );

    const reducedContext = coachContextService.buildMinimalContext(context);

    // Keep authenticated user identity even when
    // financial context must be reduced.

    reducedContext.user = context.user ?? {
      displayName: null,
    };

    messages = buildMessages({
      message,

      history: compactHistory(history).slice(-2),

      context: reducedContext,
    });

    usedReducedContext = true;

    try {
      completion = await callGroq({
        client,

        model,

        reasoningEffort,

        messages,

        maxTokens,
      });
    } catch (retryError) {
      console.error("Groq Coach retry error:", retryError);

      throw normalizeGroqError(retryError);
    }
  }

  // ====================================================
  // EXTRACT
  // ====================================================

  let answer = extractAnswer(completion);

  if (!answer) {
    const error = new Error("WalletWise Coach did not return a response.");

    error.statusCode = 502;

    throw error;
  }

  // ====================================================
  // NORMALIZE TERMINOLOGY
  // ====================================================

  answer = normalizeCoachTerminology(answer);

  answer = cleanupAnswerFormatting(answer);

  answer = enforceWordLimit(answer);

  // ====================================================
  // FIRST VALIDATION
  // ====================================================

  const firstValidation = validateFinalAnswer(answer, context);

  let safetyStatus = "PASSED";

  let numericStatus = "PASSED";

  let semanticStatus = "PASSED";

  let removedUnsafeLines = 0;

  let removedNumbers = 0;

  let removedSemanticClaims = 0;

  // ====================================================
  // SANITIZE
  // ====================================================

  if (!firstValidation.valid) {
    if (!firstValidation.numeric.valid) {
      console.warn(
        "WalletWise Coach numeric guard detected unsupported values:",

        firstValidation.numeric.unsupported,
      );
    }

    if (!firstValidation.semantic.valid) {
      console.warn(
        "WalletWise Coach semantic guard detected unsupported claims:",

        firstValidation.semantic.unsupported,
      );
    }

    const sanitized = sanitizeAnswer(answer, context);

    removedUnsafeLines = sanitized.removedLineCount;

    removedNumbers = sanitized.numericClaims.length;

    removedSemanticClaims = sanitized.semanticClaims.length;

    let cleaned = cleanupAnswerFormatting(sanitized.answer);

    cleaned = normalizeCoachTerminology(cleaned);

    cleaned = enforceWordLimit(cleaned);

    const secondValidation = validateFinalAnswer(cleaned, context);

    if (secondValidation.valid && cleaned.length >= 20) {
      answer = cleaned;

      safetyStatus = "SANITIZED";

      if (!firstValidation.numeric.valid) {
        numericStatus = "SANITIZED";
      }

      if (!firstValidation.semantic.valid) {
        semanticStatus = "SANITIZED";
      }
    } else {
      answer = buildVerifiedFallback(context);

      safetyStatus = "FALLBACK";

      if (!firstValidation.numeric.valid) {
        numericStatus = "FALLBACK";
      }

      if (!firstValidation.semantic.valid) {
        semanticStatus = "FALLBACK";
      }
    }
  }

  // ====================================================
  // FINAL CLEANUP
  // ====================================================

  answer = normalizeCoachTerminology(answer);

  answer = cleanupAnswerFormatting(answer);

  answer = enforceWordLimit(answer);

  // ====================================================
  // FINAL SAFETY DEBUG
  // ====================================================

  const finalValidation = validateFinalAnswer(answer, context);

  console.log(
    "COACH FINAL SAFETY",

    JSON.stringify(
      {
        valid: finalValidation.valid,

        numeric: finalValidation.numeric.valid,

        semantic: finalValidation.semantic.valid,

        unsupportedNumeric: finalValidation.numeric.unsupported,

        unsupportedSemantic: finalValidation.semantic.unsupported,
      },
      null,
      2,
    ),
  );

  // ====================================================
  // RESPONSE
  // ====================================================

  return {
    period: queryPlan.targetPeriod,

    answer,

    provider: "GROQ",

    model,

    reasoningEffort,

    financialStatus:
      context?.financialPlan?.status ??
      context?.insights?.financialStatus ??
      null,

    forecastStatus: context?.forecast?.status ?? null,

    scenarioImpact: context?.scenario?.impact ?? null,

    dataUsed: {
      ...context.availability,

      userProfile: Boolean(context?.user?.displayName),

      calculations: calculations.length > 0,

      reducedContextRetry: usedReducedContext,
    },

    safety: {
      status: safetyStatus,

      numericFactGuard: numericStatus,

      semanticFactGuard: semanticStatus,

      removedUnsafeLines,

      removedUnsupportedNumbers: removedNumbers,

      removedUnsupportedSemanticClaims: removedSemanticClaims,
    },

    usage: completion.usage
      ? {
          promptTokens: completion.usage.prompt_tokens ?? null,

          completionTokens: completion.usage.completion_tokens ?? null,

          totalTokens: completion.usage.total_tokens ?? null,
        }
      : null,
  };
};

// STATUS

const getCoachStatus = () => {
  return {
    configured: Boolean(process.env.GROQ_API_KEY),

    provider: "GROQ",

    model: getCoachModel(),

    reasoningEffort: getCoachReasoningEffort(),

    maxAnswerWords: MAX_ANSWER_WORDS,

    contextRouting: true,

    deterministicCalculations: true,

    authenticatedUserContext: true,
  };
};

// EXPORT

const coachService = {
  askCoach,

  getCoachStatus,
};

export default coachService;
