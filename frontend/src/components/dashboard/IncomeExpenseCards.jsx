import { useEffect, useRef, useState } from "react";

// HELPERS

const toNumber = (value) => {
  const number = Number(value ?? 0);
  return Number.isFinite(number) ? number : 0;
};

const formatCurrency = (value, decimals = 2) =>
  new Intl.NumberFormat("en-ZA", {
    style: "currency",
    currency: "ZAR",
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(toNumber(value));

const formatCardAmount = (value) =>
  `R${new Intl.NumberFormat("en-US", {
    maximumFractionDigits: 0,
  }).format(toNumber(value))}`;

const asArray = (value) => {
  if (Array.isArray(value)) return value;

  for (const key of [
    "items",
    "data",
    "transactions",
    "categories",
    "breakdown",
  ]) {
    if (Array.isArray(value?.[key])) return value[key];
  }

  return [];
};

const formatMonth = (value, offset = 0) => {
  if (!value) return "Selected month";

  const [year, month] = value.split("-").map(Number);

  return new Date(year, month - 1 + offset, 1).toLocaleDateString("en-ZA", {
    month: "long",
    year: "numeric",
  });
};

// MONTH-TO-MONTH COMPARISON

const compareMonths = (current, previousValue) => {
  const currentAmount = toNumber(current);

  if (
    previousValue === null ||
    previousValue === undefined ||
    previousValue === "" ||
    !Number.isFinite(Number(previousValue))
  ) {
    return {
      previous: null,
      difference: null,
      percentage: null,
      label: "—",
    };
  }

  const previous = Number(previousValue);
  const difference = currentAmount - previous;

  if (previous === 0) {
    return {
      previous,
      difference,
      percentage: null,
      label: currentAmount > 0 ? "New" : "—",
    };
  }

  const percentage = (difference / Math.abs(previous)) * 100;

  return {
    previous,
    difference,
    percentage,
    label: `${percentage > 0 ? "+" : ""}${percentage.toFixed(1)}%`,
  };
};

const getTrendClass = (type, comparison) => {
  const change = comparison.percentage;

  if (change === null || change === 0) {
    return "ww-ie-neutral";
  }

  if (type === "income") {
    return change > 0 ? "ww-ie-positive" : "ww-ie-negative";
  }

  // Lower expenses are generally favourable.
  return change < 0 ? "ww-ie-positive" : "ww-ie-negative";
};

// CATEGORY HELPERS

const getCategoryName = (item) => {
  const category = item.category;

  return String(
    item.categoryName ??
      item.name ??
      item.label ??
      (typeof category === "string" ? category : category?.name) ??
      "Uncategorised",
  );
};

const getCategoryAmount = (item) =>
  toNumber(
    item.totalSpent ??
      item.totalSpending ??
      item.spent ??
      item.amount ??
      item.total ??
      item.value,
  );

// TRANSACTION HELPERS

const getTransactionType = (item) => {
  if (item.isIncome === true) return "income";
  if (item.isExpense === true) return "expense";

  const rawType = String(
    item.direction ??
      item.transactionType ??
      item.type ??
      item.entryType ??
      item.flow ??
      "",
  ).toUpperCase();

  if (
    ["INCOME", "CREDIT", "DEPOSIT", "INFLOW"].some((type) =>
      rawType.includes(type),
    )
  ) {
    return "income";
  }

  if (
    ["EXPENSE", "DEBIT", "WITHDRAWAL", "OUTFLOW"].some((type) =>
      rawType.includes(type),
    )
  ) {
    return "expense";
  }

  if (toNumber(item.creditAmount) > 0) return "income";
  if (toNumber(item.debitAmount) > 0) return "expense";

  if (Number(item.amount) < 0) return "expense";

  return null;
};

const getTransactionAmount = (item) =>
  Math.abs(
    toNumber(
      item.amount ??
        item.transactionAmount ??
        item.value ??
        item.creditAmount ??
        item.debitAmount,
    ),
  );

const getTransactionName = (item) =>
  item.description ??
  item.merchantName ??
  item.merchant?.name ??
  item.title ??
  "Transaction";

const getTransactionCategory = (item) => {
  const category = item.category;

  return String(
    item.categoryName ??
      (typeof category === "string" ? category : category?.name) ??
      "Uncategorised",
  );
};

const formatDate = (value) => {
  if (!value) return "Date unavailable";

  const date = new Date(value);

  return Number.isNaN(date.getTime())
    ? "Date unavailable"
    : date.toLocaleDateString("en-ZA", {
        day: "numeric",
        month: "short",
        year: "numeric",
      });
};

// MAIN COMPONENT

const IncomeExpenseCards = ({
  summary,
  previousSummary = null,
  categories = [],
  transactions = [],
  financialPlan = null,
  selectedMonth,
}) => {
  const [activeCard, setActiveCard] = useState(null);
  const [activeTab, setActiveTab] = useState("overview");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [expandedId, setExpandedId] = useState(null);

  const closeRef = useRef(null);
  const drawerRef = useRef(null);
  const previousFocusRef = useRef(null);

  const income = toNumber(summary?.totalIncome);
  const expenses = toNumber(summary?.totalSpending);

  const incomeComparison = compareMonths(income, previousSummary?.totalIncome);

  const expenseComparison = compareMonths(
    expenses,
    previousSummary?.totalSpending,
  );

  // ====================================================
  // OPEN AND CLOSE
  // ====================================================

  const openDetails = (type) => {
    previousFocusRef.current = document.activeElement;

    setActiveCard(type);
    setActiveTab("overview");
    setCategoryFilter("");
    setExpandedId(null);
  };

  const closeDetails = () => setActiveCard(null);

  useEffect(() => {
    if (!activeCard) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeRef.current?.focus();

    const handleKeyDown = (event) => {
      if (event.key === "Escape") {
        setActiveCard(null);
      }

      if (event.key === "Tab") {
        const buttons = Array.from(
          drawerRef.current?.querySelectorAll("button:not(:disabled)") ?? [],
        );

        if (!buttons.length) return;

        const first = buttons[0];
        const last = buttons[buttons.length - 1];

        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", handleKeyDown);
      previousFocusRef.current?.focus?.();
    };
  }, [activeCard]);

  // ====================================================
  // DETAILS DATA
  // ====================================================

  const isIncome = activeCard === "income";
  const total = isIncome ? income : expenses;

  const comparison = isIncome ? incomeComparison : expenseComparison;

  const plannedAmount = isIncome
    ? financialPlan?.planned?.expectedIncome
    : financialPlan?.planned?.categoryBudgetTotal;

  const categoryRows = asArray(categories)
    .map((item) => ({
      name: getCategoryName(item),
      amount: getCategoryAmount(item),
    }))
    .filter((item) => item.amount > 0)
    .sort((a, b) => b.amount - a.amount);

  const categoryTotal = categoryRows.reduce(
    (sum, item) => sum + item.amount,
    0,
  );

  const filteredTransactions = asArray(transactions)
    .filter((item) => getTransactionType(item) === activeCard)
    .filter(
      (item) =>
        !categoryFilter ||
        getTransactionCategory(item).toLowerCase() ===
          categoryFilter.toLowerCase(),
    );

  // ====================================================
  // RENDER
  // ====================================================

  return (
    <>
      {/* INCOME AND EXPENSE CARDS */}

      <div className="ww-ie-cards">
        {[
          {
            type: "income",
            title: "Income",
            amount: income,
            comparison: incomeComparison,
          },
          {
            type: "expense",
            title: "Expense",
            amount: expenses,
            comparison: expenseComparison,
          },
        ].map((card) => (
          <div className="ww-ie-card-container" key={card.type}>
            <button
              type="button"
              className={`ww-ie-card ww-ie-card--${card.type}`}
              onClick={() => openDetails(card.type)}
              aria-label={`View ${card.title} details`}
            >
              <span className="ww-ie-card-title">{card.title}</span>

              <strong className="ww-ie-card-value">
                {formatCardAmount(card.amount)}
              </strong>

              <span
                className={`ww-ie-card-change ${getTrendClass(
                  card.type,
                  card.comparison,
                )}`}
                title="Compared with previous month"
              >
                {card.comparison.label}
              </span>
            </button>
          </div>
        ))}
      </div>

      {/* CLICKABLE DETAILS PANEL */}

      {activeCard && (
        <div
          className="ww-ie-overlay"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              closeDetails();
            }
          }}
        >
          <aside
            ref={drawerRef}
            className="ww-ie-drawer"
            role="dialog"
            aria-modal="true"
            aria-labelledby="ww-ie-detail-title"
          >
            {/* HEADER */}

            <div className="ww-ie-drawer-top">
              <span>WALLET WISE AI</span>

              <button
                ref={closeRef}
                type="button"
                className="ww-ie-close"
                onClick={closeDetails}
                aria-label="Close details"
              >
                ×
              </button>
            </div>

            <div className="ww-ie-drawer-heading">
              <h2 id="ww-ie-detail-title">
                {isIncome ? "Income" : "Expense"} Details
              </h2>

              <p>{formatMonth(selectedMonth)}</p>
            </div>

            {/* CURRENT MONTH */}

            <div className="ww-ie-total-box">
              <span>
                {formatMonth(selectedMonth)} {isIncome ? "Income" : "Expenses"}
              </span>

              <strong>{formatCurrency(total)}</strong>

              <small>Actual amount for the selected month</small>
            </div>

            {/* PREVIOUS MONTH */}

            <div className="ww-ie-plan-box">
              <span>
                {formatMonth(selectedMonth, -1)}{" "}
                {isIncome ? "Income" : "Expenses"}
              </span>

              <strong>
                {comparison.previous === null
                  ? "Unavailable"
                  : formatCurrency(comparison.previous)}
              </strong>

              <small>Previous month's actual amount</small>
            </div>

            {/* COMPARISON */}

            <div className="ww-ie-plan-box">
              <span>Month-to-month change</span>

              <strong className={getTrendClass(activeCard, comparison)}>
                {comparison.label}
              </strong>

              <small>
                {comparison.difference === null
                  ? "Previous-month data is unavailable."
                  : comparison.previous === 0
                    ? "A percentage cannot be calculated from a zero base."
                    : `Difference: ${
                        comparison.difference > 0
                          ? "+"
                          : comparison.difference < 0
                            ? "−"
                            : ""
                      }${formatCurrency(Math.abs(comparison.difference))}`}
              </small>
            </div>

            {/* MONTHLY PLAN */}

            {plannedAmount != null && (
              <div className="ww-ie-plan-box">
                <span>
                  {isIncome ? "Expected Income" : "Planned Category Budget"}
                </span>

                <strong>{formatCurrency(plannedAmount)}</strong>

                <small>From your monthly financial plan</small>
              </div>
            )}

            {/* TABS */}

            <div className="ww-ie-tabs">
              <button
                type="button"
                className={activeTab === "overview" ? "active" : ""}
                aria-pressed={activeTab === "overview"}
                onClick={() => setActiveTab("overview")}
              >
                Overview
              </button>

              <button
                type="button"
                className={activeTab === "transactions" ? "active" : ""}
                aria-pressed={activeTab === "transactions"}
                onClick={() => setActiveTab("transactions")}
              >
                Transactions
              </button>
            </div>

            {/* OVERVIEW */}

            {activeTab === "overview" && (
              <section className="ww-ie-content">
                {isIncome ? (
                  <>
                    <h3>Income Overview</h3>

                    <div className="ww-ie-info-row">
                      <span>Current income</span>
                      <strong>{formatCurrency(income)}</strong>
                    </div>

                    <div className="ww-ie-info-row">
                      <span>Previous income</span>
                      <strong>
                        {comparison.previous === null
                          ? "Unavailable"
                          : formatCurrency(comparison.previous)}
                      </strong>
                    </div>

                    <p className="ww-ie-muted">
                      Open the Transactions tab to see individual income
                      records.
                    </p>
                  </>
                ) : (
                  <>
                    <h3>Spending by Category</h3>

                    {categoryRows.length === 0 ? (
                      <p className="ww-ie-empty">
                        No spending category data is available for this month.
                      </p>
                    ) : (
                      categoryRows.map((category) => {
                        const percentage =
                          categoryTotal > 0
                            ? (category.amount / categoryTotal) * 100
                            : 0;

                        return (
                          <button
                            type="button"
                            className="ww-ie-category"
                            key={category.name}
                            onClick={() => {
                              setCategoryFilter(category.name);
                              setActiveTab("transactions");
                            }}
                          >
                            <span className="ww-ie-category-heading">
                              <span>{category.name}</span>
                              <strong>{formatCurrency(category.amount)}</strong>
                            </span>

                            <span className="ww-ie-progress-track">
                              <span
                                className="ww-ie-progress-fill"
                                style={{
                                  width: `${Math.min(100, percentage)}%`,
                                }}
                              />
                            </span>

                            <small>
                              {percentage.toFixed(1)}% of categorised spending
                            </small>
                          </button>
                        );
                      })
                    )}
                  </>
                )}
              </section>
            )}

            {/* TRANSACTIONS */}

            {activeTab === "transactions" && (
              <section className="ww-ie-content">
                <div className="ww-ie-section-heading">
                  <h3>
                    {isIncome ? "Income Transactions" : "Expense Transactions"}
                  </h3>

                  <span>{filteredTransactions.length} entries</span>
                </div>

                {categoryFilter && (
                  <button
                    type="button"
                    className="ww-ie-filter"
                    onClick={() => setCategoryFilter("")}
                  >
                    {categoryFilter} × Clear filter
                  </button>
                )}

                {filteredTransactions.length === 0 ? (
                  <p className="ww-ie-empty">
                    No matching transactions were identified in the loaded data.
                  </p>
                ) : (
                  filteredTransactions.map((transaction, index) => {
                    const id =
                      transaction.id ??
                      transaction._id ??
                      transaction.transactionId ??
                      index;

                    return (
                      <div className="ww-ie-transaction-wrapper" key={id}>
                        <button
                          type="button"
                          className="ww-ie-transaction"
                          aria-expanded={expandedId === id}
                          onClick={() =>
                            setExpandedId(expandedId === id ? null : id)
                          }
                        >
                          <span className="ww-ie-transaction-text">
                            <strong>{getTransactionName(transaction)}</strong>

                            <small>
                              {formatDate(transaction.bookedAt)}
                              {" · "}
                              {getTransactionCategory(transaction)}
                            </small>
                          </span>

                          <strong
                            className={
                              isIncome ? "ww-ie-positive" : "ww-ie-negative"
                            }
                          >
                            {isIncome ? "+" : "−"}
                            {formatCurrency(getTransactionAmount(transaction))}
                          </strong>
                        </button>

                        {expandedId === id && (
                          <div className="ww-ie-transaction-detail">
                            <div>
                              <span>Category</span>
                              <strong>
                                {getTransactionCategory(transaction)}
                              </strong>
                            </div>

                            <div>
                              <span>Amount</span>
                              <strong>
                                {formatCurrency(
                                  getTransactionAmount(transaction),
                                )}
                              </strong>
                            </div>

                            <div>
                              <span>Date</span>
                              <strong>
                                {formatDate(transaction.bookedAt)}
                              </strong>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </section>
            )}
          </aside>
        </div>
      )}
    </>
  );
};

export default IncomeExpenseCards;
