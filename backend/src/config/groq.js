import Groq from "groq-sdk";

let client = null;

// GROQ CLIENT

export const getGroqClient = () => {
  const apiKey = process.env.GROQ_API_KEY;

  if (!apiKey) {
    const error = new Error(
      "WalletWise AI is not configured. GROQ_API_KEY is missing.",
    );

    error.statusCode = 503;

    throw error;
  }

  if (!client) {
    client = new Groq({
      apiKey,
    });
  }

  return client;
};

// COACH MODEL

export const getCoachModel = () => {
  return process.env.GROQ_COACH_MODEL || "openai/gpt-oss-120b";
};

// COACH REASONING

export const getCoachReasoningEffort = () => {
  const effort = process.env.GROQ_REASONING_EFFORT || "low";

  const allowed = ["low", "medium", "high"];

  return allowed.includes(effort) ? effort : "low";
};

// STATEMENT MODEL
//
// Statement classification is much simpler than the
// financial Coach.
//
// We can therefore use the smaller/faster model.

export const getStatementModel = () => {
  return process.env.GROQ_STATEMENT_MODEL || "openai/gpt-oss-20b";
};
