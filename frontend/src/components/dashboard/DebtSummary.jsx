import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import "./FinancialWidgets.css";

const amount = (value) => {
  if (value === undefined || value === null || value === "") {
    return null;
  }

  const number = Number(value);

  return Number.isFinite(number) ? number : null;
};

const money = (value) =>
  value === null
    ? "—"
    : new Intl.NumberFormat("en-ZA", {
        style: "currency",
        currency: "ZAR",
        maximumFractionDigits: 2,
      }).format(value);

const rowsOf = (input) => {
  const value = input?.data ?? input;

  if (Array.isArray(value)) return value;

  return value?.debts ?? value?.items ?? [];
};

function DebtIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="3" y="5" width="18" height="14" rx="2" />

      <path d="M3 10h18M7 15h4" />
    </svg>
  );
}

export default function DebtSummary({ debts }) {
  const [selected, setSelected] = useState(null);
  const [showAll, setShowAll] = useState(false);

  const data = debts?.data ?? debts;

  const rows = useMemo(
    () =>
      rowsOf(debts).map((item, index) => {
        const original = amount(item.originalBalance);

        const balance = amount(item.currentBalance ?? item.balance);

        const suppliedProgress = amount(
          item.payoffProgressPercentage ?? item.progressPercentage,
        );

        const calculatedProgress =
          original !== null && original > 0 && balance !== null
            ? ((original - balance) / original) * 100
            : null;

        return {
          ...item,

          key: item.id ?? `debt-${index}`,

          name: String(item.name ?? "Unnamed debt"),

          original,
          balance,

          planned: amount(item.plannedMonthlyPayment),

          minimum: amount(item.minimumPayment),

          interest: amount(item.interestRate),

          estimatedInterest: amount(item.estimatedMonthlyInterest),

          progress: calculatedProgress ?? suppliedProgress,
        };
      }),
    [debts],
  );

  const totalBalance =
    amount(data?.totalCurrentBalance) ??
    (rows.length
      ? rows.reduce((sum, debt) => sum + (debt.balance ?? 0), 0)
      : null);

  const monthlyPayments =
    amount(data?.totalPlannedMonthlyPayment) ??
    (rows.length
      ? rows.reduce((sum, debt) => sum + (debt.planned ?? debt.minimum ?? 0), 0)
      : null);

  const visible = showAll ? rows : rows.slice(0, 3);

  useEffect(() => {
    if (!selected) return;

    const onEscape = (event) => {
      if (event.key === "Escape") {
        setSelected(null);
      }
    };

    document.addEventListener("keydown", onEscape);

    return () => document.removeEventListener("keydown", onEscape);
  }, [selected]);

  return (
    <div className="ww-fw ww-fw-debts">
      {/* SUMMARY */}

      <div className="ww-fw-debt-summary">
        <div>
          <span>Outstanding balance</span>

          <strong>{money(totalBalance)}</strong>
        </div>

        <div>
          <span>Planned monthly payment</span>

          <strong>{money(monthlyPayments)}</strong>
        </div>
      </div>

      {/* DEBT LIST */}

      {rows.length === 0 ? (
        <p className="ww-fw-empty">
          No active debts found in your financial plan.
        </p>
      ) : (
        <div className="ww-fw-stack">
          {visible.map((item) => (
            <button
              className="ww-fw-debt-row"
              type="button"
              key={item.key}
              onClick={() => setSelected(item)}
              title={`View ${item.name} debt details`}
            >
              <span className="ww-fw-debt-icon">
                <DebtIcon />
              </span>

              <span className="ww-fw-debt-info">
                <span className="ww-fw-name">{item.name}</span>

                <span className="ww-fw-muted">
                  {money(item.balance)} remaining
                </span>

                <span className="ww-fw-progress">
                  <i
                    style={{
                      width: `${Math.min(
                        100,
                        Math.max(0, item.progress ?? 0),
                      )}%`,
                    }}
                  />
                </span>
              </span>

              <span className="ww-fw-debt-percent">
                {item.progress === null
                  ? "—"
                  : `${Math.max(0, item.progress).toFixed(1)}%`}
              </span>
            </button>
          ))}
        </div>
      )}

      {/* VIEW ALL */}

      {rows.length > 3 && (
        <button
          type="button"
          className="ww-fw-more"
          onClick={() => setShowAll((current) => !current)}
        >
          {showAll ? "Show fewer debts" : `View all ${rows.length} debts`}
        </button>
      )}

      {/* DEBT DETAILS */}

      {selected &&
        createPortal(
          <div
            className="ww-fw-overlay"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget) {
                setSelected(null);
              }
            }}
          >
            <aside
              className="ww-fw-drawer"
              role="dialog"
              aria-modal="true"
              aria-label={`${selected.name} debt details`}
            >
              <div className="ww-fw-drawer-head">
                <h2>{selected.name}</h2>

                <button
                  type="button"
                  aria-label="Close debt details"
                  onClick={() => setSelected(null)}
                >
                  ×
                </button>
              </div>

              <div className="ww-fw-drawer-content">
                <p className="ww-fw-eyebrow">Debt repayment overview</p>

                <strong className="ww-fw-big-money">
                  {money(selected.balance)}
                </strong>

                <p className="ww-fw-muted">Current outstanding balance</p>

                <dl className="ww-fw-details">
                  <div>
                    <dt>Original balance</dt>
                    <dd>{money(selected.original)}</dd>
                  </div>

                  <div>
                    <dt>Paid down</dt>
                    <dd>
                      {selected.progress === null
                        ? "—"
                        : `${Math.max(0, selected.progress).toFixed(2)}%`}
                    </dd>
                  </div>

                  <div>
                    <dt>Planned monthly repayment</dt>
                    <dd>{money(selected.planned)}</dd>
                  </div>

                  <div>
                    <dt>Minimum payment</dt>
                    <dd>{money(selected.minimum)}</dd>
                  </div>

                  <div>
                    <dt>Annual interest rate</dt>
                    <dd>
                      {selected.interest === null
                        ? "—"
                        : `${selected.interest}%`}
                    </dd>
                  </div>

                  <div>
                    <dt>Estimated monthly interest</dt>
                    <dd>{money(selected.estimatedInterest)}</dd>
                  </div>

                  <div>
                    <dt>Payment due day</dt>
                    <dd>{selected.dueDay ?? "Not set"}</dd>
                  </div>

                  <div>
                    <dt>Status</dt>
                    <dd>{selected.status ?? "Not provided"}</dd>
                  </div>
                </dl>

                {selected.description && (
                  <p className="ww-fw-note">{selected.description}</p>
                )}

                <p className="ww-fw-note">
                  Planned repayments do not confirm that a payment was made.
                  This is a read-only debt summary.
                </p>

                <button
                  type="button"
                  className="ww-fw-primary"
                  onClick={() => setSelected(null)}
                >
                  Close details
                </button>
              </div>
            </aside>
          </div>,
          document.body,
        )}
    </div>
  );
}
