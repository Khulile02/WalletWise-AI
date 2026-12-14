import { useMemo, useState } from "react";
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

const sections = [
  {
    key: "categories",
    label: "Category budgets",
    color: "#12b9bd",
  },
  {
    key: "bills",
    label: "Bills",
    color: "#4a98cd",
  },
  {
    key: "goals",
    label: "Savings goals",
    color: "#49c7a0",
  },
  {
    key: "debts",
    label: "Debt repayments",
    color: "#e7a75e",
  },
];

const readName = (category) =>
  typeof category === "string" ? category : (category?.name ?? "Uncategorised");

// DETAIL ROWS

function getDetailRows(key, plan) {
  if (key === "categories") {
    return (plan?.budget?.allocations ?? []).map((item, index) => ({
      key: item.allocationId ?? index,

      label: readName(item.category),

      value: amount(item.planned),

      caption: `Spent: ${money(amount(item.spent))}`,
    }));
  }

  if (key === "bills") {
    return (plan?.bills?.bills ?? []).map((item, index) => ({
      key: item.id ?? index,

      label: item.name ?? "Unnamed bill",

      value: amount(item.expectedAmount),

      caption: `${
        item.paymentStatus ?? (item.paid ? "PAID" : "UNCONFIRMED")
      } · Outstanding: ${money(amount(item.outstandingAmount))}`,
    }));
  }

  if (key === "goals") {
    return (plan?.goals?.goals ?? []).map((item, index) => ({
      key: item.id ?? index,

      label: item.name ?? "Unnamed goal",

      value: amount(
        item.effectiveMonthlyContribution ??
          item.requiredMonthlyContribution ??
          item.plannedMonthlyContribution,
      ),

      caption: `${money(amount(item.currentAmount))} saved toward ${money(
        amount(item.targetAmount),
      )}`,
    }));
  }

  if (key === "debts") {
    return (plan?.debts?.debts ?? []).map((item, index) => ({
      key: item.id ?? index,

      label: item.name ?? "Unnamed debt",

      value: amount(item.plannedMonthlyPayment ?? item.minimumPayment),

      caption: `Balance: ${money(amount(item.currentBalance))}`,
    }));
  }

  return [];
}

// MAIN COMPONENT

export default function FinancialPlanCard({ plan }) {
  const [activeSection, setActiveSection] = useState(null);

  const financial = plan?.data ?? plan;

  const planned = financial?.planned;

  const actual = financial?.actual;

  const budget = financial?.budget;

  const expectedIncome = amount(planned?.expectedIncome);

  const totalPlanned = amount(planned?.totalPlanned);

  const remainingBuffer = amount(planned?.remainingBuffer);

  const shortfall = amount(planned?.shortfall);

  const monthlyLimit = amount(budget?.monthlyLimit);

  // ====================================================
  // MONTHLY COMMITMENTS
  // ====================================================

  const commitments = useMemo(
    () => [
      {
        ...sections[0],
        value: amount(planned?.categoryBudgetTotal),
      },
      {
        ...sections[1],
        value: amount(planned?.billCommitments),
      },
      {
        ...sections[2],
        value: amount(planned?.activeGoalContribution),
      },
      {
        ...sections[3],
        value: amount(planned?.debtRepayments),
      },
    ],
    [planned],
  );

  const selected =
    commitments.find((section) => section.key === activeSection) ?? null;

  const details = selected ? getDetailRows(selected.key, financial) : [];

  const proportion =
    expectedIncome > 0 && totalPlanned !== null
      ? Math.min(100, Math.max(0, (totalPlanned / expectedIncome) * 100))
      : 0;

  // ====================================================
  // EMPTY STATE
  // ====================================================

  if (!financial || !planned) {
    return (
      <div className="ww-fw ww-fw-plan">
        <p className="ww-fw-empty">
          No financial plan is available for the selected month.
        </p>
      </div>
    );
  }

  return (
    <div className="ww-fw ww-fw-plan">
      {/* ================================================
          THREE MAIN FINANCIAL VALUES
          ================================================ */}

      <div className="ww-fw-plan-top">
        <div className="ww-fw-plan-stat">
          <span>Expected income</span>

          <strong>{money(expectedIncome)}</strong>
        </div>

        <div className="ww-fw-plan-stat">
          <span>Planned commitments</span>

          <strong>{money(totalPlanned)}</strong>
        </div>

        <div className={`ww-fw-plan-stat ${shortfall > 0 ? "is-warning" : ""}`}>
          <span>
            {shortfall > 0 ? "Planned shortfall" : "Remaining buffer"}
          </span>

          <strong>{money(shortfall > 0 ? shortfall : remainingBuffer)}</strong>
        </div>
      </div>

      {/* ================================================
          PLANNED COMMITMENTS PROGRESS
          ================================================ */}

      <div className="ww-fw-plan-progress-head">
        <span>Income assigned to planned commitments</span>

        <strong>
          {expectedIncome > 0 && totalPlanned !== null
            ? `${((totalPlanned / expectedIncome) * 100).toFixed(1)}%`
            : "—"}
        </strong>
      </div>

      <div
        className="ww-fw-progress ww-fw-plan-track"
        role="progressbar"
        aria-label="Income allocated to planned commitments"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={proportion}
      >
        <i
          style={{
            width: `${proportion}%`,
          }}
        />
      </div>

      {/* ================================================
          ADDITIONAL INFORMATION
          ================================================ */}

      <div className="ww-fw-plan-subfacts">
        <span>
          Overall spending limit: <strong>{money(monthlyLimit)}</strong>
        </span>

        <span>
          Plan status: <strong>{financial.status ?? "Not available"}</strong>
        </span>

        {actual && (
          <span>
            Actual spending:{" "}
            <strong>{money(amount(actual.actualSpending))}</strong>
          </span>
        )}
      </div>

      {/* ================================================
          CLICKABLE BREAKDOWN
          ================================================ */}

      <h3 className="ww-fw-plan-label">Monthly commitments</h3>

      <div className="ww-fw-plan-breakdown">
        {commitments.map((section) => (
          <button
            type="button"
            key={section.key}
            className={`ww-fw-plan-item ${
              activeSection === section.key ? "is-selected" : ""
            }`}
            onClick={() =>
              setActiveSection((current) =>
                current === section.key ? null : section.key,
              )
            }
            aria-expanded={activeSection === section.key}
          >
            <span
              className="ww-fw-plan-dot"
              style={{
                backgroundColor: section.color,
              }}
            />

            <span className="ww-fw-name">{section.label}</span>

            <strong>{money(section.value)}</strong>

            <span className="ww-fw-chevron">
              {activeSection === section.key ? "−" : "+"}
            </span>
          </button>
        ))}
      </div>

      {/* ================================================
          EXPANDED DETAILS
          ================================================ */}

      {selected && (
        <section
          className="ww-fw-plan-details"
          aria-label={`${selected.label} details`}
        >
          <div className="ww-fw-plan-details-head">
            <h4>{selected.label}</h4>

            <button
              type="button"
              onClick={() => setActiveSection(null)}
              aria-label="Close breakdown"
            >
              Close ×
            </button>
          </div>

          {details.length === 0 ? (
            <p className="ww-fw-empty">
              No individual records were returned for this section.
            </p>
          ) : (
            <div className="ww-fw-plan-detail-list">
              {details.map((item) => (
                <div key={item.key} className="ww-fw-plan-detail-row">
                  <span>
                    <strong>{item.label}</strong>

                    <small>{item.caption}</small>
                  </span>

                  <strong>{money(item.value)}</strong>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      <p className="ww-fw-note">
        This is a planning overview. Expected income and commitments are not
        confirmed payments, and the overall spending limit is separate from
        category allocations.
      </p>
    </div>
  );
}
