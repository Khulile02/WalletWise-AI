import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import {
  applyDashboardSuggestion,
  dismissDashboardSuggestion,
  getCategoryBreakdown,
  getCurrentUser,
  getDashboardSummary,
  getMerchantBreakdown,
  getMonthlyFinancialPlan,
  getMonthlyTrend,
  getOngoingSuggestions,
  getRecentTransactions,
  getRemainingBalance,
  recordDashboardActivity,
  refreshOngoingSuggestions,
} from "./dashboard.api.js";

import IncomeExpenseCards from "../../components/dashboard/IncomeExpenseCards.jsx";
import SpendingHabitsChart from "../../components/dashboard/SpendingHabitsChart/SpendingHabitsChart.jsx";
import MonthlyTrendChart from "../../components/dashboard/MonthlyTrendChart.jsx";
import MerchantBreakdown from "../../components/dashboard/MerchantBreakdown.jsx";
import RecentTransactions from "../../components/dashboard/RecentTransactions/RecentTransactions.jsx";
import CurrentBudget from "../../components/dashboard/CurrentBudget/CurrentBudget.jsx";
import GoalsSummary from "../../components/dashboard/GoalsSummary.jsx";
import DebtSummary from "../../components/dashboard/DebtSummary.jsx";
import FinancialPlanCard from "../../components/dashboard/FinancialPlanCard.jsx";
import SuggestionsPanel from "../../components/dashboard/SuggestionsPanel.jsx";
import DashboardCoach from "../../components/dashboard/DashboardCoach/DashboardCoach.jsx";

import "./dashboard.css";

// ======================================================
// CONFIGURATION
// ======================================================

const EMPTY_SUMMARY = {
  totalIncome: "0.00",
  totalSpending: "0.00",
  netCashFlow: "0.00",
  transactionCount: 0,
};

// ======================================================
// DATE HELPERS
// ======================================================

const pad = (value) => String(value).padStart(2, "0");

function getSouthAfricanToday() {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Johannesburg",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());

  const value = (type) => parts.find((part) => part.type === type)?.value;

  return `${value("year")}-${value("month")}-${value("day")}`;
}

function currentMonth() {
  return getSouthAfricanToday().slice(0, 7);
}

function shiftMonth(value, offset) {
  const [year, month] = value.split("-").map(Number);

  const result = new Date(year, month - 1 + offset, 1);

  return `${result.getFullYear()}-${pad(result.getMonth() + 1)}`;
}

function monthDateRange(value) {
  const [year, month] = value.split("-").map(Number);

  return {
    from: `${year}-${pad(month)}-01`,
    to: `${year}-${pad(month)}-${pad(new Date(year, month, 0).getDate())}`,
  };
}

function trendDateRange(value) {
  const [year, month] = value.split("-").map(Number);

  const start = new Date(year, month - 6, 1);
  const end = new Date(year, month, 0);

  return {
    from: `${start.getFullYear()}-${pad(start.getMonth() + 1)}-01`,

    to: `${end.getFullYear()}-${pad(end.getMonth() + 1)}-${pad(end.getDate())}`,
  };
}

function getSuggestionReferenceDate(monthValue) {
  const today = getSouthAfricanToday();
  const current = today.slice(0, 7);

  if (monthValue > current) return null;
  if (monthValue === current) return today;

  return monthDateRange(monthValue).to;
}

function greeting() {
  const hour = Number(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Africa/Johannesburg",
      hour: "2-digit",
      hourCycle: "h23",
    }).format(new Date()),
  );

  if (hour < 12) return "Good Morning";
  if (hour < 18) return "Good Afternoon";

  return "Good Evening";
}

function formatMonth(value) {
  return new Date(`${value}-01T12:00:00`).toLocaleDateString("en-ZA", {
    month: "short",
    year: "numeric",
  });
}

// ======================================================
// API HELPERS
// ======================================================

function unwrap(response) {
  return response?.data?.data ?? response?.data ?? response;
}

function toArray(value) {
  if (Array.isArray(value)) return value;

  if (Array.isArray(value?.transactions)) {
    return value.transactions;
  }

  if (Array.isArray(value?.items)) {
    return value.items;
  }

  if (Array.isArray(value?.data)) {
    return value.data;
  }

  return [];
}

function toSuggestions(value) {
  const data = unwrap(value);

  if (Array.isArray(data)) return data;

  return Array.isArray(data?.suggestions) ? data.suggestions : [];
}

// ======================================================
// CALENDAR
// ======================================================

function DashboardPeriodSelector({ selectedMonth, onMonthChange }) {
  const inputRef = useRef(null);

  const openCalendar = () => {
    const input = inputRef.current;

    if (!input) return;

    try {
      if (typeof input.showPicker === "function") {
        input.showPicker();
      } else {
        input.focus();
        input.click();
      }
    } catch {
      input.focus();
      input.click();
    }
  };

  return (
    <div className="dashboard-period-rail">
      <span className="dashboard-current-label">Current</span>

      <div className="dashboard-calendar-wrap">
        <button
          type="button"
          className="dashboard-calendar-button"
          onClick={openCalendar}
          aria-label="Select dashboard month"
          title="Change dashboard month"
        >
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <rect x="3" y="5" width="18" height="16" rx="3" />

            <path d="M16 3v4M8 3v4M3 10h18" />
          </svg>

          <span>{formatMonth(selectedMonth)}</span>
        </button>

        <input
          ref={inputRef}
          id="dashboard-month"
          className="dashboard-native-month"
          type="month"
          value={selectedMonth}
          max={currentMonth()}
          onChange={(event) => onMonthChange(event.target.value)}
          aria-label="Select dashboard month"
        />
      </div>
    </div>
  );
}

// ======================================================
// DASHBOARD PAGE
// ======================================================

export default function DashboardPage() {
  const [selectedMonth, setSelectedMonth] = useState(currentMonth);

  const selectedMonthRef = useRef(selectedMonth);

  const [reloadKey, setReloadKey] = useState(0);
  const [currentUser, setCurrentUser] = useState(null);

  const [summary, setSummary] = useState(EMPTY_SUMMARY);

  const [previousSummary, setPreviousSummary] = useState(null);

  const [categories, setCategories] = useState([]);
  const [merchants, setMerchants] = useState([]);
  const [monthlyTrend, setMonthlyTrend] = useState([]);
  const [transactions, setTransactions] = useState([]);
  const [financialPlan, setFinancialPlan] = useState(null);

  const [suggestions, setSuggestions] = useState([]);

  const [suggestionsLoading, setSuggestionsLoading] = useState(false);

  const [suggestionActionId, setSuggestionActionId] = useState(null);

  const [coachPrompt, setCoachPrompt] = useState(null);

  const [showAllTransactions, setShowAllTransactions] = useState(false);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");

  // ====================================================
  // SELECTED PERIOD
  // ====================================================

  const selectedPeriod = useMemo(() => {
    const [year, month] = selectedMonth.split("-").map(Number);

    return { year, month };
  }, [selectedMonth]);

  const monthFilters = useMemo(
    () => monthDateRange(selectedMonth),
    [selectedMonth],
  );

  const previousFilters = useMemo(
    () => monthDateRange(shiftMonth(selectedMonth, -1)),
    [selectedMonth],
  );

  const trendFilters = useMemo(
    () => trendDateRange(selectedMonth),
    [selectedMonth],
  );

  // ====================================================
  // LOAD DASHBOARD
  // ====================================================

  const loadDashboard = useCallback(
    async (isCurrent) => {
      try {
        if (isCurrent()) {
          setRefreshing(true);
          setError("");
        }

        const results = await Promise.allSettled([
          getDashboardSummary(monthFilters),

          getDashboardSummary(previousFilters),

          getCategoryBreakdown(monthFilters),

          getMerchantBreakdown(monthFilters),

          getMonthlyTrend(trendFilters),

          getRecentTransactions(),

          getMonthlyFinancialPlan(selectedPeriod.year, selectedPeriod.month),

          getRemainingBalance(),

          getCurrentUser(),

          getOngoingSuggestions({
            status: "PENDING",
            limit: 6,
            year: selectedPeriod.year,
            month: selectedPeriod.month,
          }),
        ]);

        if (!isCurrent()) return;

        const [
          summaryResult,
          previousResult,
          categoryResult,
          merchantResult,
          trendResult,
          transactionResult,
          planResult,
          ,
          userResult,
          suggestionResult,
        ] = results;

        const valueOf = (result, fallback) =>
          result?.status === "fulfilled"
            ? (unwrap(result.value) ?? fallback)
            : fallback;

        setSummary(valueOf(summaryResult, EMPTY_SUMMARY));

        setPreviousSummary(valueOf(previousResult, null));

        setCategories(valueOf(categoryResult, []));

        setMerchants(valueOf(merchantResult, []));

        setMonthlyTrend(valueOf(trendResult, []));

        setTransactions(valueOf(transactionResult, []));

        setFinancialPlan(valueOf(planResult, null));

        setCurrentUser(valueOf(userResult, null));

        setSuggestions(
          suggestionResult.status === "fulfilled"
            ? toSuggestions(suggestionResult.value)
            : [],
        );

        const allCoreFailed = [
          summaryResult,
          categoryResult,
          trendResult,
          transactionResult,
        ].every((result) => result.status === "rejected");

        if (allCoreFailed) {
          setError("Unable to load dashboard data.");
        }
      } catch (loadError) {
        if (isCurrent()) {
          console.error("Dashboard failed to load:", loadError);

          setError("Unable to load dashboard data.");
        }
      } finally {
        if (isCurrent()) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [
      monthFilters,
      previousFilters,
      trendFilters,
      selectedPeriod.year,
      selectedPeriod.month,
    ],
  );

  useEffect(() => {
    let active = true;

    loadDashboard(() => active);

    return () => {
      active = false;
    };
  }, [loadDashboard, reloadKey]);

  // ====================================================
  // FILTER TRANSACTIONS
  // ====================================================

  const selectedMonthTransactions = useMemo(() => {
    const start = Date.parse(`${monthFilters.from}T00:00:00.000Z`);

    const end = Date.parse(`${monthFilters.to}T23:59:59.999Z`);

    const timeOf = (transaction) =>
      Date.parse(
        transaction.bookedAt ??
          transaction.transactionDate ??
          transaction.date ??
          "",
      );

    return toArray(transactions)
      .filter((transaction) => {
        const time = timeOf(transaction);

        return Number.isFinite(time) && time >= start && time <= end;
      })
      .sort((a, b) => timeOf(b) - timeOf(a));
  }, [transactions, monthFilters]);

  const visibleTransactions = showAllTransactions
    ? selectedMonthTransactions
    : selectedMonthTransactions.slice(0, 6);

  // ====================================================
  // USER
  // ====================================================

  const user = currentUser?.user ?? currentUser;

  const displayName =
    user?.displayName ?? user?.name ?? user?.email?.split("@")?.[0] ?? "there";

  const todayLabel = new Date().toLocaleDateString("en-ZA", {
    timeZone: "Africa/Johannesburg",
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });

  // ====================================================
  // MONTH SELECTION
  // ====================================================

  const handleMonthChange = (value) => {
    if (
      !/^\d{4}-(0[1-9]|1[0-2])$/.test(value) ||
      value === selectedMonth ||
      value > currentMonth()
    ) {
      return;
    }

    selectedMonthRef.current = value;
    setSelectedMonth(value);
    setShowAllTransactions(false);
  };

  // ====================================================
  // NAVIGATION
  // ====================================================

  const jumpToSection = (id) => {
    document.getElementById(id)?.scrollIntoView({
      behavior: "smooth",
      block: "start",
    });
  };

  // ====================================================
  // REFRESH FINANCIAL PLAN
  // ====================================================

  const refreshFinancialPlan = async () => {
    const monthAtRequest = selectedMonth;

    const result = await getMonthlyFinancialPlan(
      selectedPeriod.year,
      selectedPeriod.month,
    );

    if (selectedMonthRef.current === monthAtRequest) {
      setFinancialPlan(unwrap(result));
    }
  };

  // ====================================================
  // REFRESH SUGGESTIONS
  // ====================================================

  const handleRefreshSuggestions = async () => {
    const monthAtRequest = selectedMonth;

    const referenceDate = getSuggestionReferenceDate(monthAtRequest);

    if (!referenceDate) return;

    try {
      setSuggestionsLoading(true);

      await refreshOngoingSuggestions({
        referenceDate,
        transactionLookbackMonths: 12,
        limit: 8,
      });

      const result = await getOngoingSuggestions({
        status: "PENDING",
        limit: 6,
        year: selectedPeriod.year,
        month: selectedPeriod.month,
      });

      if (selectedMonthRef.current === monthAtRequest) {
        setSuggestions(toSuggestions(result));
      }
    } catch (requestError) {
      console.error("Suggestion refresh failed:", requestError);
    } finally {
      setSuggestionsLoading(false);
    }
  };

  // ====================================================
  // APPLY SUGGESTION
  // ====================================================

  const handleApplySuggestion = async (suggestion) => {
    if (!suggestion?.id) return;

    const monthAtRequest = selectedMonth;

    try {
      setSuggestionActionId(suggestion.id);

      await applyDashboardSuggestion(suggestion.id);

      const [planResult, summaryResult, suggestionResult] =
        await Promise.allSettled([
          getMonthlyFinancialPlan(selectedPeriod.year, selectedPeriod.month),

          getDashboardSummary(monthFilters),

          getOngoingSuggestions({
            status: "PENDING",
            limit: 6,
            year: selectedPeriod.year,
            month: selectedPeriod.month,
          }),
        ]);

      if (selectedMonthRef.current !== monthAtRequest) {
        return;
      }

      if (planResult.status === "fulfilled") {
        setFinancialPlan(unwrap(planResult.value));
      }

      if (summaryResult.status === "fulfilled") {
        setSummary(unwrap(summaryResult.value));
      }

      if (suggestionResult.status === "fulfilled") {
        setSuggestions(toSuggestions(suggestionResult.value));
      }
    } catch (requestError) {
      console.error("Suggestion application failed:", requestError);
    } finally {
      setSuggestionActionId(null);
    }
  };

  // ====================================================
  // DISMISS SUGGESTION
  // ====================================================

  const handleDismissSuggestion = async (suggestion) => {
    if (!suggestion?.id) return;

    const monthAtRequest = selectedMonth;

    try {
      setSuggestionActionId(suggestion.id);

      await dismissDashboardSuggestion(suggestion.id);

      if (selectedMonthRef.current === monthAtRequest) {
        setSuggestions((items) =>
          items.filter((item) => item.id !== suggestion.id),
        );
      }
    } catch (requestError) {
      console.error("Suggestion dismiss failed:", requestError);
    } finally {
      setSuggestionActionId(null);
    }
  };

  // ====================================================
  // TRACK INSIGHT ACTIVITY
  // ====================================================

  const handleSuggestionViewed = useCallback((suggestionId) => {
    recordDashboardActivity({
      type: "SUGGESTION_VIEWED",
      suggestionId,
      surface: "INSIGHTS_FEED",
    }).catch(() => {});
  }, []);

  // ====================================================
  // AI COACH
  // ====================================================

  const handleSuggestionCoach = (prompt) => {
    setCoachPrompt({
      id: Date.now(),
      text: prompt,
    });

    jumpToSection("dashboard-coach");
  };

  const growthInsight = suggestions[0];

  // ====================================================
  // LOADING
  // ====================================================

  if (loading) {
    return (
      <main className="dashboard-page">
        <div className="dashboard-state" role="status">
          <div className="dashboard-loader" />
          <p>Loading dashboard...</p>
        </div>
      </main>
    );
  }

  // ====================================================
  // ERROR
  // ====================================================

  if (error) {
    return (
      <main className="dashboard-page">
        <div className="dashboard-state dashboard-error" role="alert">
          <h2>Dashboard unavailable</h2>

          <p>{error}</p>

          <button
            type="button"
            onClick={() => {
              setLoading(true);
              setReloadKey((key) => key + 1);
            }}
          >
            Try again
          </button>
        </div>
      </main>
    );
  }

  // ====================================================
  // MAIN DASHBOARD
  // ====================================================

  return (
    <main className="dashboard-page" aria-busy={refreshing}>
      {refreshing && (
        <div
          className="dashboard-refresh-status"
          role="status"
          aria-label="Updating dashboard"
        >
          <span className="dashboard-refresh-dot" />
          Updating...
        </div>
      )}

      <div className="dashboard-layout">
        {/* ===========================================
            LEFT COLUMN
            =========================================== */}

        <aside className="dashboard-intro-column">
          {/* GREETING */}

          <header className="dashboard-hero">
            <h1>Dashboard</h1>

            <h2>
              {greeting()}, {displayName}
            </h2>

            <p className="dashboard-today">{todayLabel}</p>
          </header>

          {/* QUICK ACTIONS */}

          <nav className="dashboard-shortcuts" aria-label="Dashboard shortcuts">
            <button
              type="button"
              onClick={() => jumpToSection("dashboard-debts")}
            >
              Debt Payoff Plan?
            </button>

            <button
              type="button"
              onClick={() => jumpToSection("dashboard-coach")}
            >
              Ask AI
            </button>

            <button
              type="button"
              onClick={() => jumpToSection("dashboard-budget")}
            >
              Budget?
            </button>

            <button
              type="button"
              onClick={() => jumpToSection("dashboard-spending")}
            >
              Spending?
            </button>

            <button
              type="button"
              onClick={() => jumpToSection("dashboard-plan")}
            >
              Upcoming Bills?
            </button>
          </nav>

          {/* GROWTH INSIGHT AND AI PANEL */}

          <div className="dashboard-assistant-panel">
            {/* GROWTH INSIGHT */}

            <section className="dashboard-growth-card">
              <div className="dashboard-growth-inner">
                <p className="dashboard-accent-label">
                  <span aria-hidden="true">✧</span>
                  Growth Insight
                </p>

                <h3>
                  {growthInsight?.title ??
                    growthInsight?.headline ??
                    "Your financial progress"}
                </h3>

                <p className="dashboard-growth-description">
                  {growthInsight?.description ??
                    growthInsight?.message ??
                    growthInsight?.summary ??
                    "Review your monthly budget."}
                </p>

                <button
                  type="button"
                  className="dashboard-text-link"
                  onClick={() => {
                    if (growthInsight?.id) {
                      handleSuggestionViewed(growthInsight.id);
                    }

                    jumpToSection("dashboard-insights");
                  }}
                >
                  View insights ↗
                </button>
              </div>
            </section>

            {/* WALLET WISE AI */}

            <section
              className="dashboard-card dashboard-coach-card"
              id="dashboard-coach"
            >
              <div className="dashboard-coach-header">Wallet Wise AI</div>

              <div className="dashboard-coach-body">
                <DashboardCoach
                  displayName={displayName}
                  year={selectedPeriod.year}
                  month={selectedPeriod.month}
                  externalPrompt={coachPrompt}
                />
              </div>
            </section>
          </div>
        </aside>

        {/* ===========================================
            CENTRE COLUMN
            =========================================== */}

        <div className="dashboard-main-column">
          {/* VERTICAL CALENDAR */}

          <DashboardPeriodSelector
            selectedMonth={selectedMonth}
            onMonthChange={handleMonthChange}
          />

          {/* UPPER GRID */}

          <div className="dashboard-main-upper">
            <div className="dashboard-main-upper-left">
              {/* INCOME AND EXPENSE */}

              <section
                className="dashboard-summary-area"
                aria-label="Income and expenses"
              >
                <div className="dashboard-summary-inner">
                  <IncomeExpenseCards
                    summary={summary}
                    previousSummary={previousSummary}
                    categories={categories}
                    transactions={selectedMonthTransactions}
                    financialPlan={financialPlan}
                    selectedMonth={selectedMonth}
                  />
                </div>
              </section>

              {/* SPENDING HABITS */}

              <section
                className="dashboard-card dashboard-spending-card"
                id="dashboard-spending"
              >
                <div className="dashboard-card-header">
                  <h2>Spending habits</h2>
                </div>

                <SpendingHabitsChart
                  selectedMonth={selectedMonth}
                  onMonthSelect={handleMonthChange}
                  userId={user?.id ?? user?._id ?? "default"}
                />
              </section>
            </div>

            {/* CURRENT BUDGET */}

            <CurrentBudget plan={financialPlan} />
          </div>

          {/* =========================================
              TRANSACTIONS, CASH FLOW AND GOALS
              ========================================= */}

          <div className="dashboard-feature-grid">
            {/* RECENT TRANSACTIONS */}

            <section
              className="dashboard-card dashboard-transactions-card"
              id="dashboard-transactions"
            >
              <div className="dashboard-card-header dashboard-card-header-filled">
                <h2>Recent Transactions</h2>
              </div>

              <div className="dashboard-card-body dashboard-transactions-body">
                <RecentTransactions transactions={visibleTransactions} />
              </div>

              <div className="dashboard-transactions-footer">
                {selectedMonthTransactions.length > 6 && (
                  <button
                    type="button"
                    className="dashboard-view-more"
                    onClick={() => setShowAllTransactions((show) => !show)}
                  >
                    {showAllTransactions ? "Show less" : "View more"}
                  </button>
                )}
              </div>
            </section>

            <div className="dashboard-feature-stack">
              {/* CASH FLOW */}

              <MonthlyTrendChart
                data={monthlyTrend}
                selectedMonth={selectedMonth}
                onMonthSelect={handleMonthChange}
              />

              {/* GOALS */}

              <GoalsSummary
                goals={financialPlan?.goals ?? null}
                onGoalSaved={refreshFinancialPlan}
              />
            </div>
          </div>

          {/* =========================================
              LOWER FINANCIAL CARDS
              ========================================= */}

          <div className="dashboard-main-lower">
            {/* MERCHANTS */}

            <section
              className="dashboard-card dashboard-merchants-card"
              id="dashboard-merchants"
            >
              <div className="dashboard-card-header dashboard-card-header-filled">
                <h2>Top Merchants</h2>
              </div>

              <div className="dashboard-card-body">
                <MerchantBreakdown merchants={merchants} />
              </div>
            </section>

            {/* DEBTS */}

            <section
              className="dashboard-card dashboard-debts-card"
              id="dashboard-debts"
            >
              <div className="dashboard-card-header dashboard-card-header-filled">
                <h2>Debts</h2>
              </div>

              <div className="dashboard-card-body">
                <DebtSummary debts={financialPlan?.debts ?? null} />
              </div>
            </section>

            {/* FINANCIAL PLAN */}

            <section
              className="dashboard-card dashboard-plan-card"
              id="dashboard-plan"
            >
              <div className="dashboard-card-header dashboard-card-header-filled">
                <h2>Financial Plan</h2>
              </div>

              <div className="dashboard-card-body">
                <FinancialPlanCard plan={financialPlan} />
              </div>
            </section>
          </div>
        </div>

        {/* ===========================================
            RIGHT COLUMN
            =========================================== */}

        <aside className="dashboard-side-column">
          {/* QUICK ACCESS */}

          <section className="dashboard-card dashboard-quick-card">
            <div className="dashboard-card-header dashboard-card-header-filled">
              <h2>Quick access &amp; Tips</h2>
            </div>

            <div className="dashboard-quick-list">
              <button
                type="button"
                onClick={() => jumpToSection("dashboard-budget")}
              >
                <span>Review monthly budget</span>
                <b aria-hidden="true">›</b>
              </button>

              <button
                type="button"
                onClick={() => jumpToSection("dashboard-goals")}
              >
                <span>Track savings goals</span>
                <b aria-hidden="true">›</b>
              </button>

              <button
                type="button"
                onClick={() => jumpToSection("dashboard-spending")}
              >
                <span>Check spending habits</span>
                <b aria-hidden="true">›</b>
              </button>

              <button
                type="button"
                onClick={() => jumpToSection("dashboard-debts")}
              >
                <span>Review current debt</span>
                <b aria-hidden="true">›</b>
              </button>

              <button
                type="button"
                onClick={() => jumpToSection("dashboard-coach")}
              >
                <span>Ask your AI coach</span>
                <b aria-hidden="true">›</b>
              </button>
            </div>
          </section>

          {/* INSIGHTS */}

          <section className="dashboard-card dashboard-insight-preview">
            <div className="dashboard-card-header dashboard-card-header-filled">
              <h2>Insights</h2>
            </div>

            <div className="dashboard-insight-items">
              {suggestions.length === 0 ? (
                <article className="dashboard-insight-mini">
                  <h3>No new insights</h3>

                  <button
                    type="button"
                    onClick={() => jumpToSection("dashboard-insights")}
                  >
                    View insights
                  </button>
                </article>
              ) : (
                suggestions.slice(0, 3).map((suggestion, index) => (
                  <article
                    className="dashboard-insight-mini"
                    key={suggestion.id ?? index}
                  >
                    <h3>
                      {suggestion.title ??
                        suggestion.headline ??
                        "Financial insight"}
                    </h3>

                    <p>
                      {suggestion.description ??
                        suggestion.message ??
                        suggestion.summary ??
                        ""}
                    </p>

                    <button
                      type="button"
                      onClick={() => {
                        if (suggestion.id) {
                          handleSuggestionViewed(suggestion.id);
                        }

                        jumpToSection("dashboard-insights");
                      }}
                    >
                      Review insight
                    </button>
                  </article>
                ))
              )}
            </div>
          </section>
        </aside>
      </div>

      {/* =============================================
          FULL RECOMMENDATIONS
          ============================================= */}

      <section
        className="dashboard-card dashboard-insights-section"
        id="dashboard-insights"
      >
        <div className="dashboard-card-header dashboard-card-header-filled">
          <h2>WalletWise Insights</h2>
        </div>

        <div className="dashboard-card-body">
          <SuggestionsPanel
            suggestions={suggestions}
            loading={suggestionsLoading}
            actionId={suggestionActionId}
            onRefresh={handleRefreshSuggestions}
            onApply={handleApplySuggestion}
            onDismiss={handleDismissSuggestion}
            onViewed={handleSuggestionViewed}
            onCoach={handleSuggestionCoach}
          />
        </div>
      </section>
    </main>
  );
}
