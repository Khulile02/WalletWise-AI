import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

import "./RecentTransactions.css";

// HELPERS

const getName = (value) => {
  if (typeof value === "string") {
    return value.trim();
  }

  if (value && typeof value === "object") {
    return String(value.name ?? value.displayName ?? value.label ?? "").trim();
  }

  return "";
};

const getAmount = (value) => {
  if (value === null || value === undefined) {
    return null;
  }

  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

const formatAmount = (amount, outflow) => {
  if (amount === null) return "—";

  const number = new Intl.NumberFormat("en-ZA", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Math.abs(amount));

  const sign = amount === 0 ? "" : outflow ? "- " : "+ ";

  return `${sign}R${number}`;
};

const formatDate = (value) => {
  if (!value) return "Date unavailable";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "Date unavailable";
  }

  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Africa/Johannesburg",
  }).format(date);
};

const isOutflow = (transaction, amount) => {
  const direction = String(
    transaction.direction ?? transaction.transactionType ?? "",
  ).toUpperCase();

  if (["OUTFLOW", "EXPENSE", "DEBIT", "WITHDRAWAL"].includes(direction)) {
    return true;
  }

  if (["INFLOW", "INCOME", "CREDIT", "DEPOSIT"].includes(direction)) {
    return false;
  }

  return amount !== null && amount < 0;
};

const getIconType = (category, merchant) => {
  const value = `${category} ${merchant}`.toLowerCase();

  if (/groc|supermarket|food shop|pick n pay|checkers|spar/.test(value)) {
    return "groceries";
  }

  if (/transport|fuel|petrol|uber|bolt|taxi|parking/.test(value)) {
    return "transport";
  }

  if (/dining|restaurant|takeaway|coffee|kfc|mcdonald/.test(value)) {
    return "dining";
  }

  if (/subscription|netflix|spotify|stream|entertainment/.test(value)) {
    return "subscription";
  }

  if (/shopping|clothing|fashion|retail/.test(value)) {
    return "shopping";
  }

  if (/health|pharmacy|medical|doctor/.test(value)) {
    return "health";
  }

  if (/rent|home|housing|electricity|utilities/.test(value)) {
    return "home";
  }

  if (/salary|income|payment received/.test(value)) {
    return "income";
  }

  return "general";
};

// CATEGORY ICONS

function TransactionIcon({ type }) {
  const shared = {
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.65,
    strokeLinecap: "round",
    strokeLinejoin: "round",
  };

  const paths = {
    groceries: (
      <>
        <path d="M5 9h14l-1.2 11H6.2L5 9Z" />
        <path d="M9 10V7a3 3 0 0 1 6 0v3" />
      </>
    ),

    transport: (
      <>
        <path d="m5 15 1.5-7A2 2 0 0 1 8.5 6h7a2 2 0 0 1 2 2l1.5 7" />
        <path d="M4 15h16v4H4z" />
        <path d="M6 19v2M18 19v2M5.5 12h13" />
        <circle cx="7" cy="17" r=".65" />
        <circle cx="17" cy="17" r=".65" />
      </>
    ),

    dining: (
      <>
        <path d="M5 7h12v6a6 6 0 0 1-12 0V7Z" />
        <path d="M17 8h2a3 3 0 0 1 0 6h-2" />
        <path d="M4 21h16M8 3v2M12 3v2" />
      </>
    ),

    subscription: (
      <>
        <rect x="3" y="4" width="18" height="16" rx="3" />
        <path d="m10 8 6 4-6 4V8Z" />
      </>
    ),

    shopping: (
      <>
        <path d="M5 8h14l1 13H4L5 8Z" />
        <path d="M9 9V6a3 3 0 0 1 6 0v3" />
      </>
    ),

    health: (
      <>
        <rect x="4" y="4" width="16" height="16" rx="3" />
        <path d="M12 8v8M8 12h8" />
      </>
    ),

    home: (
      <>
        <path d="m3 11 9-8 9 8" />
        <path d="M5 10v11h14V10M10 21v-7h4v7" />
      </>
    ),

    income: (
      <>
        <rect x="3" y="7" width="18" height="14" rx="2" />
        <path d="M3 10h18M12 3v8M8 7l4 4 4-4" />
      </>
    ),

    general: (
      <>
        <path d="M6 3h9l4 4v14H6V3Z" />
        <path d="M15 3v5h4M9 12h7M9 16h7" />
      </>
    ),
  };

  return (
    <svg
      width="27"
      height="27"
      viewBox="0 0 24 24"
      aria-hidden="true"
      {...shared}
    >
      {paths[type] ?? paths.general}
    </svg>
  );
}

function InfoIcon() {
  return (
    <svg
      width="21"
      height="21"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v6M12 7.5h.01" strokeLinecap="round" />
    </svg>
  );
}

// NORMALIZE TRANSACTIONS

const normalizeTransaction = (transaction, index) => {
  const merchant =
    getName(transaction.merchant) ||
    getName(transaction.merchantName) ||
    getName(transaction.payee) ||
    getName(transaction.description) ||
    "Unknown merchant";

  const category =
    getName(transaction.category) ||
    getName(transaction.categoryName) ||
    getName(transaction.category_label) ||
    "Uncategorised";

  const amount = getAmount(transaction.amount);

  const outflow = isOutflow(transaction, amount);

  return {
    key: transaction.id ?? `transaction-${index}`,
    id: transaction.id ?? null,
    merchant,
    category,
    amount,
    outflow,
    bookedAt:
      transaction.bookedAt ??
      transaction.transactionDate ??
      transaction.date ??
      null,
    description: transaction.description ?? null,
    account:
      getName(transaction.account) || getName(transaction.accountName) || null,
    status: transaction.status ?? null,
    reference: transaction.reference ?? transaction.externalReference ?? null,
    iconType: getIconType(category, merchant),
  };
};

// TRANSACTION DETAILS DRAWER

function TransactionDetails({ transaction, onClose, onFilterCategory }) {
  const closeButtonRef = useRef(null);
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState("");

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    const previousFocus = document.activeElement;

    document.body.style.overflow = "hidden";
    closeButtonRef.current?.focus();

    const handleEscape = (event) => {
      if (event.key === "Escape") {
        onClose();
      }
    };

    document.addEventListener("keydown", handleEscape);

    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", handleEscape);

      if (previousFocus && typeof previousFocus.focus === "function") {
        previousFocus.focus();
      }
    };
  }, [onClose]);

  const copyId = async () => {
    if (!transaction.id) return;

    try {
      await navigator.clipboard.writeText(String(transaction.id));

      setCopied(true);
      setCopyError("");
    } catch {
      setCopyError(
        "Unable to copy automatically. Please select and copy the ID.",
      );
    }
  };

  return createPortal(
    <div
      className="ww-rt-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <aside
        className="ww-rt-drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby="ww-rt-drawer-title"
      >
        <div className="ww-rt-drawer-header">
          <div>
            <span className="ww-rt-drawer-eyebrow">WALLET WISE AI</span>

            <h2 id="ww-rt-drawer-title">Transaction Details</h2>
          </div>

          <button
            ref={closeButtonRef}
            type="button"
            className="ww-rt-close"
            onClick={onClose}
            aria-label="Close transaction details"
          >
            ×
          </button>
        </div>

        <div className="ww-rt-drawer-content">
          <div className="ww-rt-detail-summary">
            <span className="ww-rt-detail-icon">
              <TransactionIcon type={transaction.iconType} />
            </span>

            <div>
              <h3>{transaction.merchant}</h3>

              <span>{transaction.category}</span>
            </div>
          </div>

          <div
            className={`ww-rt-detail-amount ${
              transaction.outflow ? "ww-rt-negative" : "ww-rt-positive"
            }`}
          >
            {formatAmount(transaction.amount, transaction.outflow)}
          </div>

          <p className="ww-rt-amount-caption">
            {transaction.outflow ? "Money spent" : "Money received"}
          </p>

          <h3 className="ww-rt-detail-heading">Transaction Information</h3>

          <dl className="ww-rt-detail-list">
            <div>
              <dt>Merchant</dt>
              <dd>{transaction.merchant}</dd>
            </div>

            <div>
              <dt>Category</dt>
              <dd>{transaction.category}</dd>
            </div>

            <div>
              <dt>Date</dt>
              <dd>{formatDate(transaction.bookedAt)}</dd>
            </div>

            <div>
              <dt>Direction</dt>
              <dd>
                {transaction.outflow ? "Expense / Outflow" : "Income / Inflow"}
              </dd>
            </div>

            {transaction.account && (
              <div>
                <dt>Account</dt>
                <dd>{transaction.account}</dd>
              </div>
            )}

            {transaction.status && (
              <div>
                <dt>Status</dt>
                <dd>
                  <span className="ww-rt-status">
                    {String(transaction.status).replace(/_/g, " ")}
                  </span>
                </dd>
              </div>
            )}

            {transaction.description && (
              <div>
                <dt>Description</dt>
                <dd>{transaction.description}</dd>
              </div>
            )}

            {transaction.reference && (
              <div>
                <dt>Reference</dt>
                <dd>{transaction.reference}</dd>
              </div>
            )}

            {transaction.id && (
              <div>
                <dt>Transaction ID</dt>
                <dd className="ww-rt-id">{transaction.id}</dd>
              </div>
            )}
          </dl>

          {copyError && (
            <p className="ww-rt-copy-error" role="alert">
              {copyError}
            </p>
          )}

          <div className="ww-rt-drawer-actions">
            <button
              type="button"
              className="ww-rt-filter-action"
              onClick={() => {
                onFilterCategory(transaction.category);
                onClose();
              }}
            >
              View {transaction.category} transactions
            </button>

            {transaction.id && (
              <button
                type="button"
                className="ww-rt-copy-action"
                onClick={copyId}
              >
                {copied ? "ID copied" : "Copy transaction ID"}
              </button>
            )}

            <button type="button" className="ww-rt-done" onClick={onClose}>
              Close
            </button>
          </div>
        </div>
      </aside>
    </div>,
    document.body,
  );
}

// RECENT TRANSACTIONS

export default function RecentTransactions({ transactions = [] }) {
  const [selectedTransaction, setSelectedTransaction] = useState(null);

  const [activeCategory, setActiveCategory] = useState(null);

  const normalizedTransactions = useMemo(() => {
    const source = Array.isArray(transactions)
      ? transactions
      : Array.isArray(transactions?.transactions)
        ? transactions.transactions
        : Array.isArray(transactions?.items)
          ? transactions.items
          : Array.isArray(transactions?.data)
            ? transactions.data
            : [];

    return source.map(normalizeTransaction);
  }, [transactions]);

  const visibleTransactions = useMemo(() => {
    if (!activeCategory) {
      return normalizedTransactions;
    }

    return normalizedTransactions.filter(
      (transaction) =>
        transaction.category.toLowerCase() === activeCategory.toLowerCase(),
    );
  }, [normalizedTransactions, activeCategory]);

  const toggleCategoryFilter = (category) => {
    setActiveCategory((current) => (current === category ? null : category));
  };

  const openDetails = (transaction) => {
    setSelectedTransaction(transaction);
  };

  const closeDetails = () => {
    setSelectedTransaction(null);
  };

  return (
    <div className="ww-rt">
      {activeCategory && (
        <div className="ww-rt-active-filter">
          <span>
            Showing: <strong>{activeCategory}</strong>
          </span>

          <button type="button" onClick={() => setActiveCategory(null)}>
            Clear filter ×
          </button>
        </div>
      )}

      {visibleTransactions.length === 0 ? (
        <div className="ww-rt-empty">
          <TransactionIcon type="general" />

          <p>
            {activeCategory
              ? `No ${activeCategory} transactions in the current list.`
              : "No transactions found for this month."}
          </p>

          {activeCategory && (
            <button type="button" onClick={() => setActiveCategory(null)}>
              Show all transactions
            </button>
          )}
        </div>
      ) : (
        <div className="ww-rt-list" aria-label="Recent transaction list">
          {visibleTransactions.map((transaction) => (
            <div
              key={transaction.key}
              className="ww-rt-row"
              onClick={() => openDetails(transaction)}
            >
              {/* CATEGORY ICON — FILTERS CATEGORY */}

              <button
                type="button"
                className="ww-rt-icon-button"
                onClick={(event) => {
                  event.stopPropagation();

                  toggleCategoryFilter(transaction.category);
                }}
                aria-label={`Filter by ${transaction.category}`}
                title={`Filter by ${transaction.category}`}
              >
                <TransactionIcon type={transaction.iconType} />
              </button>

              {/* MERCHANT, CATEGORY AND DATE */}

              <div className="ww-rt-main">
                <div className="ww-rt-first-line">
                  <button
                    type="button"
                    className="ww-rt-merchant"
                    onClick={(event) => {
                      event.stopPropagation();
                      openDetails(transaction);
                    }}
                    title={`View ${transaction.merchant} transaction`}
                  >
                    {transaction.merchant}
                  </button>

                  <span className="ww-rt-separator">–</span>

                  <button
                    type="button"
                    className={`ww-rt-category ${
                      activeCategory === transaction.category ? "is-active" : ""
                    }`}
                    onClick={(event) => {
                      event.stopPropagation();

                      toggleCategoryFilter(transaction.category);
                    }}
                    title={`Filter by ${transaction.category}`}
                  >
                    {transaction.category}
                  </button>
                </div>

                <button
                  type="button"
                  className="ww-rt-date"
                  onClick={(event) => {
                    event.stopPropagation();
                    openDetails(transaction);
                  }}
                >
                  {formatDate(transaction.bookedAt)}
                </button>
              </div>

              {/* INFO BUTTON AND AMOUNT */}

              <div className="ww-rt-right">
                <button
                  type="button"
                  className="ww-rt-info-button"
                  onClick={(event) => {
                    event.stopPropagation();
                    openDetails(transaction);
                  }}
                  title="View transaction information"
                  aria-label={`More information about ${transaction.merchant}`}
                >
                  <InfoIcon />
                </button>

                <button
                  type="button"
                  className={`ww-rt-amount ${
                    transaction.outflow ? "ww-rt-negative" : "ww-rt-positive"
                  }`}
                  onClick={(event) => {
                    event.stopPropagation();
                    openDetails(transaction);
                  }}
                  title="View transaction details"
                >
                  {formatAmount(transaction.amount, transaction.outflow)}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {selectedTransaction && (
        <TransactionDetails
          transaction={selectedTransaction}
          onClose={closeDetails}
          onFilterCategory={setActiveCategory}
        />
      )}
    </div>
  );
}
