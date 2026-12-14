import apiClient from "../../api/apiClient.js";

// SUMMARY

export const getDashboardSummary = async (filters = {}) => {
  const response = await apiClient.get("/analytics/summary", {
    params: filters,
  });

  return response.data.data;
};

// CATEGORIES

export const getCategoryBreakdown = async (filters = {}) => {
  const response = await apiClient.get("/analytics/categories", {
    params: filters,
  });

  return response.data.data;
};

// MERCHANTS

export const getMerchantBreakdown = async (filters = {}) => {
  const response = await apiClient.get("/analytics/merchants", {
    params: filters,
  });

  return response.data.data;
};

// MONTHLY TREND

export const getMonthlyTrend = async (filters = {}) => {
  const response = await apiClient.get("/analytics/monthly", {
    params: filters,
  });

  return response.data.data;
};

// TRANSACTIONS

export const getRecentTransactions = async () => {
  const response = await apiClient.get("/transactions");

  return response.data.data;
};

// FINANCIAL PLAN

export const getMonthlyFinancialPlan = async (year, month) => {
  const response = await apiClient.get("/planning/monthly", {
    params: {
      year,
      month,
    },
  });

  return response.data.data;
};

// REMAINING BALANCE

export const getRemainingBalance = async () => {
  const response = await apiClient.get("/balances/remaining");

  return response.data.data;
};

// CURRENT AUTHENTICATED USER

export const getCurrentUser = async () => {
  const response = await apiClient.get("/auth/me");

  return response.data.data;
};

// ONGOING SUGGESTIONS
//
// These are already personalized by User Activity
// when the authenticated user is available.

export const getOngoingSuggestions = async ({
  status = "PENDING",
  limit = 6,
} = {}) => {
  const response = await apiClient.get("/suggestions/ongoing", {
    params: {
      status,
      limit,
    },
  });

  return response.data.data;
};

// REFRESH SUGGESTIONS
//
// Generation/persistence only.
// This does not automatically apply a suggestion.

export const refreshOngoingSuggestions = async ({
  referenceDate = null,
  transactionLookbackMonths = 12,
  limit = 8,
} = {}) => {
  const response = await apiClient.post("/suggestions/refresh", {
    referenceDate,
    transactionLookbackMonths,
    limit,
  });

  return response.data.data;
};

// APPLY SUGGESTION

export const applyDashboardSuggestion = async (suggestionId) => {
  const response = await apiClient.post(`/suggestions/${suggestionId}/apply`);

  return response.data.data;
};

// DISMISS SUGGESTION

export const dismissDashboardSuggestion = async (suggestionId) => {
  const response = await apiClient.post(`/suggestions/${suggestionId}/dismiss`);

  return response.data.data;
};

// USER ACTIVITY

export const recordDashboardActivity = async (activity) => {
  const response = await apiClient.post("/user-activity", activity);

  return response.data.data;
};

// AI COACH

export const sendDashboardCoachMessage = async ({
  message,
  year,
  month,
  history = [],
}) => {
  const response = await apiClient.post("/coach/message", {
    message,
    year,
    month,
    history,
  });

  return response.data.data;
};
