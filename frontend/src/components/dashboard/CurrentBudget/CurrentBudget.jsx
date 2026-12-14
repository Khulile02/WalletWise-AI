import { useEffect, useMemo, useState } from "react";

import { getCategoryColor } from "../SpendingHabitsChart/categoryColors.js";
import "./CurrentBudget.css";

// MONEY HELPERS

const toNumber = (value) => {
  if (value === null || value === undefined || value === "") {
    return null;
  }

  const number = Number(value);

  return Number.isFinite(number) ? number : null;
};

const firstAmount = (...values) => {
  for (const value of values) {
    const number = toNumber(value);

    if (number !== null && number >= 0) {
      return number;
    }
  }

  return null;
};

const formatMoney = (amount) => {
  if (amount === null || amount === undefined) {
    return "Unavailable";
  }

  return new Intl.NumberFormat("en-ZA", {
    style: "currency",
    currency: "ZAR",
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(amount);
};

const compactMoney = (amount) => {
  if (amount === null || amount === undefined) {
    return "—";
  }

  if (Math.abs(amount) >= 10000) {
    return `R${Number((amount / 1000).toFixed(1))}k`;
  }

  return `R${new Intl.NumberFormat("en-ZA", {
    maximumFractionDigits: 0,
  }).format(amount)}`;
};

const formatPercent = (value) => {
  if (value === null || value === undefined) {
    return "—";
  }

  return `${Number(value.toFixed(1))}%`;
};

// CATEGORY HELPERS

const getCategoryName = (allocation) => {
  const category = allocation?.category;

  return String(
    (typeof category === "string" ? category : category?.name) ??
      allocation?.categoryName ??
      allocation?.name ??
      "Uncategorised",
  ).trim();
};

// READ CATEGORY ALLOCATIONS

const readCategories = (plan) => {
  const allocations = Array.isArray(plan?.budget?.allocations)
    ? plan.budget.allocations
    : [];

  const grouped = new Map();

  for (const allocation of allocations) {
    const name = getCategoryName(allocation);
    const key = name.toLowerCase();

    const planned = toNumber(allocation.planned);
    const spent = toNumber(allocation.spent);
    const apiPercentage = toNumber(allocation.percentageUsed);

    if (!grouped.has(key)) {
      grouped.set(key, {
        key,
        name,
        planned: 0,
        spent: 0,
        plannedCount: 0,
        spentCount: 0,
        count: 0,
        apiPercentage: null,
      });
    }

    const item = grouped.get(key);

    item.count += 1;

    if (planned !== null && planned >= 0) {
      item.planned += planned;
      item.plannedCount += 1;
    }

    if (spent !== null && spent >= 0) {
      item.spent += spent;
      item.spentCount += 1;
    }

    if (apiPercentage !== null) {
      item.apiPercentage = apiPercentage;
    }
  }

  return Array.from(grouped.values()).map((item) => {
    const planned = item.plannedCount === item.count ? item.planned : null;

    const spent = item.spentCount === item.count ? item.spent : null;

    const percentage =
      planned !== null && planned > 0 && spent !== null
        ? (spent / planned) * 100
        : item.count === 1
          ? item.apiPercentage
          : null;

    return {
      key: item.key,
      name: item.name,
      planned,
      spent,
      percentage,
      color: getCategoryColor(item.name),
    };
  });
};

// CIRCULAR BUDGET CHART

const BudgetRing = ({ percentage, spent, limit, color, overBudget, label }) => {
  const radius = 60;
  const circumference = 2 * Math.PI * radius;

  // The ring is capped visually at 100%.
  // The percentage label can exceed 100%.

  const progress = Math.min(Math.max(percentage ?? 0, 0), 100);

  return (
    <svg
      className="ww-budget-ring"
      viewBox="0 0 180 180"
      role="img"
      aria-label={`${label}: ${formatPercent(percentage)} of budget used`}
    >
      {/* BACKGROUND RING */}

      <circle cx="90" cy="90" r={radius} className="ww-budget-track" />

      {/* ACTUAL SPENDING RING */}

      {progress > 0 && (
        <circle
          cx="90"
          cy="90"
          r={radius}
          fill="none"
          stroke={color}
          strokeWidth="15"
          strokeLinecap="round"
          strokeDasharray={`${
            (progress / 100) * circumference
          } ${circumference}`}
          transform="rotate(-90 90 90)"
        />
      )}

      {/* OVER-BUDGET WARNING */}

      {overBudget && (
        <circle
          cx="90"
          cy="90"
          r="76"
          fill="none"
          stroke="#ef4444"
          strokeWidth="2"
          strokeDasharray="3 6"
        />
      )}

      {/* PERCENTAGE */}

      <text
        x="90"
        y="87"
        textAnchor="middle"
        className="ww-budget-ring-percent"
      >
        {formatPercent(percentage)}
      </text>

      {/* SPENDING / BUDGET */}

      <text
        x="90"
        y="109"
        textAnchor="middle"
        className="ww-budget-ring-amount"
      >
        {compactMoney(spent)}
        {" / "}
        {compactMoney(limit)}
      </text>
    </svg>
  );
};

// MAIN CURRENT BUDGET COMPONENT

export default function CurrentBudget({ plan }) {
  // ====================================================
  // STATE
  // ====================================================

  const [showCategories, setShowCategories] = useState(false);

  const [selectedKey, setSelectedKey] = useState(null);

  // ====================================================
  // BACKEND DATA
  // ====================================================

  const budget = plan?.budget ?? null;

  const categories = useMemo(() => readCategories(plan), [plan]);

  // Reset the selected category when the viewed
  // budget month changes.

  useEffect(() => {
    setSelectedKey(null);
    setShowCategories(false);
  }, [budget?.period?.year, budget?.period?.month]);

  // ====================================================
  // CATEGORY TOTALS
  // ====================================================

  const categoryPlannedTotal =
    categories.length > 0 && categories.every((item) => item.planned !== null)
      ? categories.reduce((sum, item) => sum + item.planned, 0)
      : null;

  const categorySpentTotal =
    categories.length > 0 && categories.every((item) => item.spent !== null)
      ? categories.reduce((sum, item) => sum + item.spent, 0)
      : null;

  // ====================================================
  // OVERALL BUDGET LIMIT
  // ====================================================

  // IMPORTANT:
  // monthlyLimit is the overall spending budget.
  // expectedIncome is NOT used as the budget limit.

  const overallLimit = firstAmount(
    budget?.monthlyLimit,
    budget?.monthlyBudget,
    budget?.limit,
    plan?.planned?.categoryBudgetTotal,
    categoryPlannedTotal,
  );

  // ====================================================
  // OVERALL ACTUAL SPENDING
  // ====================================================

  // IMPORTANT FIX:
  // Use actualSpending from the backend.
  // This includes spending outside budgeted categories.

  const overallSpent = firstAmount(
    budget?.actualSpending,
    budget?.totalSpent,
    budget?.spent,
    budget?.budgetedSpending,
    categorySpentTotal,
  );

  // ====================================================
  // OVERALL PERCENTAGE USED
  // ====================================================

  const overallPercentage =
    overallSpent !== null && overallLimit !== null && overallLimit > 0
      ? (overallSpent / overallLimit) * 100
      : toNumber(budget?.percentageUsed);

  // ====================================================
  // OVERALL BUDGET STATUS
  // ====================================================

  const overallOverBudget =
    overallSpent !== null && overallLimit !== null
      ? overallSpent > overallLimit
      : (overallPercentage !== null && overallPercentage > 100) ||
        budget?.status === "OVER_BUDGET";

  // ====================================================
  // AVAILABLE TO ALLOCATE
  // ====================================================

  const availableToAllocate = toNumber(budget?.availableToAllocate);

  // ====================================================
  // UNBUDGETED SPENDING
  // ====================================================

  const unbudgetedSpending = toNumber(budget?.unbudgetedSpending) ?? 0;

  // ====================================================
  // SELECTED CATEGORY
  // ====================================================

  const selected = categories.find((item) => item.key === selectedKey) ?? null;

  // ====================================================
  // CURRENT CHART DATA
  // ====================================================

  const current = selected
    ? {
        name: selected.name,
        limit: selected.planned,
        spent: selected.spent,
        percentage: selected.percentage,
        color: selected.color,

        overBudget:
          selected.planned !== null && selected.spent !== null
            ? selected.spent > selected.planned
            : selected.percentage !== null && selected.percentage > 100,
      }
    : {
        name: "Overall Budget",
        limit: overallLimit,
        spent: overallSpent,
        percentage: overallPercentage,

        // BLUE DEFAULT
        color: "#168e9a",

        overBudget: overallOverBudget,
      };

  // ====================================================
  // REMAINING MONEY
  // ====================================================

  const remaining =
    current.limit !== null && current.spent !== null
      ? current.limit - current.spent
      : null;

  // ====================================================
  // CATEGORY SPENDING DISTRIBUTION
  // ====================================================

  const compositionTotal =
    categorySpentTotal !== null
      ? categorySpentTotal + unbudgetedSpending
      : null;

  // ====================================================
  // TOGGLE CATEGORY VIEW
  // ====================================================

  const toggleCategoryView = () => {
    setShowCategories((previous) => !previous);
    setSelectedKey(null);
  };

  // ====================================================
  // EMPTY STATE
  // ====================================================

  if (!budget) {
    return (
      <section
        className="dashboard-card dashboard-budget-card ww-budget-card"
        id="dashboard-budget"
      >
        <div className="dashboard-card-header dashboard-card-header-filled ww-budget-header">
          <h2>Current Budget</h2>
        </div>

        <div className="dashboard-card-body ww-budget-body">
          <div className="dashboard-empty">
            <p>No budget has been created for this month.</p>
          </div>
        </div>
      </section>
    );
  }

  // ====================================================
  // MAIN CARD
  // ====================================================

  return (
    <section
      className="dashboard-card dashboard-budget-card ww-budget-card"
      id="dashboard-budget"
    >
      {/* ================================================
          HEADER
          ================================================ */}

      <div className="dashboard-card-header dashboard-card-header-filled ww-budget-header">
        <h2>Current Budget</h2>

        <button
          type="button"
          className="ww-budget-expand"
          onClick={toggleCategoryView}
          aria-expanded={showCategories}
          aria-controls="ww-budget-categories"
          aria-label={
            showCategories ? "Show overall budget" : "View budget categories"
          }
          title="View budget categories"
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            aria-hidden="true"
          >
            <path
              d="M13 4h7v7M20 4l-9 9"
              strokeLinecap="round"
              strokeLinejoin="round"
            />

            <path
              d="M20 14v6H4V4h6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
      </div>

      {/* ================================================
          MAIN BODY
          ================================================ */}

      <div className="dashboard-card-body dashboard-budget-body ww-budget-body">
        {/* CIRCULAR CHART */}

        <BudgetRing
          percentage={current.percentage}
          spent={current.spent}
          limit={current.limit}
          color={current.color}
          overBudget={current.overBudget}
          label={current.name}
        />

        {/* CHART LABEL */}

        <p className="ww-budget-selection-label">
          {selected ? selected.name : "Overall monthly spending"}
        </p>

        {/* SPENDING STATUS */}

        <p
          className={`ww-budget-status ${
            current.overBudget ? "ww-budget-over" : ""
          }`}
        >
          {remaining === null
            ? "Spending or budget information unavailable"
            : remaining < 0
              ? `${formatMoney(Math.abs(remaining))} over budget`
              : remaining === 0
                ? "Your budget has been fully used"
                : `${formatMoney(remaining)} remaining ${
                    selected ? "for this category" : "this month"
                  }`}
        </p>

        {/* VIEW CATEGORIES BUTTON */}

        <button
          type="button"
          className="ww-budget-view-button"
          onClick={toggleCategoryView}
          aria-expanded={showCategories}
          aria-controls="ww-budget-categories"
        >
          {showCategories ? "Back to Overall" : "View Categories"}
        </button>

        {/* ==============================================
            CATEGORY BREAKDOWN
            ============================================== */}

        {showCategories && (
          <div className="ww-budget-breakdown" id="ww-budget-categories">
            <h3>Category Breakdown</h3>

            <p className="ww-budget-help">
              Select a category to see how much of its allocated budget has been
              spent.
            </p>

            {/* CATEGORY SPENDING DISTRIBUTION */}

            {compositionTotal !== null && compositionTotal > 0 && (
              <>
                <div
                  className="ww-budget-composition"
                  role="img"
                  aria-label="Distribution of monthly spending by category"
                >
                  {categories.map((category) => (
                    <span
                      key={category.key}
                      title={`${category.name}: ${formatMoney(category.spent)}`}
                      style={{
                        width: `${
                          ((category.spent ?? 0) / compositionTotal) * 100
                        }%`,
                        backgroundColor: category.color,
                      }}
                    />
                  ))}

                  {unbudgetedSpending > 0 && (
                    <span
                      title={`Unbudgeted: ${formatMoney(unbudgetedSpending)}`}
                      style={{
                        width: `${
                          (unbudgetedSpending / compositionTotal) * 100
                        }%`,
                        backgroundColor: "#64748b",
                      }}
                    />
                  )}
                </div>

                <p className="ww-budget-composition-note">
                  Colours show how categories contribute to actual monthly
                  spending.
                </p>
              </>
            )}

            {/* OVERALL BUDGET OPTION */}

            <button
              type="button"
              className={`ww-budget-category-row ${
                selected === null ? "is-selected" : ""
              }`}
              onClick={() => setSelectedKey(null)}
              aria-pressed={selected === null}
            >
              <span
                className="ww-budget-color-dot"
                style={{
                  backgroundColor: "#168e9a",
                }}
              />

              <span className="ww-budget-row-text">
                <strong>All Categories</strong>

                <small>
                  {formatMoney(overallSpent)}
                  {" of "}
                  {formatMoney(overallLimit)}
                </small>
              </span>

              <strong>{formatPercent(overallPercentage)}</strong>
            </button>

            {/* INDIVIDUAL CATEGORIES */}

            {categories.map((category) => (
              <button
                key={category.key}
                type="button"
                className={`ww-budget-category-row ${
                  selected?.key === category.key ? "is-selected" : ""
                }`}
                onClick={() => setSelectedKey(category.key)}
                aria-pressed={selected?.key === category.key}
              >
                <span
                  className="ww-budget-color-dot"
                  style={{
                    backgroundColor: category.color,
                  }}
                />

                <span className="ww-budget-row-text">
                  <strong>{category.name}</strong>

                  <small>
                    {formatMoney(category.spent)}
                    {" of "}
                    {formatMoney(category.planned)}
                  </small>
                </span>

                <strong
                  className={
                    category.percentage !== null && category.percentage > 100
                      ? "ww-budget-over"
                      : ""
                  }
                >
                  {formatPercent(category.percentage)}
                </strong>
              </button>
            ))}

            {/* UNBUDGETED SPENDING */}

            {unbudgetedSpending > 0 && (
              <p className="ww-budget-help">
                Unbudgeted spending: {formatMoney(unbudgetedSpending)}
              </p>
            )}

            {/* AVAILABLE CATEGORY ALLOCATION */}

            {availableToAllocate !== null && (
              <p className="ww-budget-help">
                Available to allocate to categories:{" "}
                {formatMoney(availableToAllocate)}
              </p>
            )}

            {/* CATEGORY CONTRIBUTION */}

            {selected &&
              selected.spent !== null &&
              overallLimit !== null &&
              overallLimit > 0 && (
                <p className="ww-budget-contribution">
                  {selected.name} spending uses{" "}
                  {formatPercent((selected.spent / overallLimit) * 100)} of your
                  overall monthly budget.
                </p>
              )}

            {/* VALIDATION WARNING */}

            {categoryPlannedTotal !== null &&
              overallLimit !== null &&
              categoryPlannedTotal > overallLimit && (
                <p className="ww-budget-help ww-budget-over" role="alert">
                  Category allocations exceed the overall monthly budget by{" "}
                  {formatMoney(categoryPlannedTotal - overallLimit)}.
                </p>
              )}
          </div>
        )}
      </div>
    </section>
  );
}
