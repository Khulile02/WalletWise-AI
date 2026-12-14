import { useEffect, useId, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Area, AreaChart, ResponsiveContainer, Tooltip } from "recharts";
import "./CashFlowGoals.css";

const numberOrNull = (value) =>
  value === null ||
  value === undefined ||
  value === "" ||
  !Number.isFinite(Number(value))
    ? null
    : Number(value);

const currency = (value) =>
  value === null
    ? "—"
    : new Intl.NumberFormat("en-ZA", {
        style: "currency",
        currency: "ZAR",
        maximumFractionDigits: 2,
      }).format(value);

const monthNames = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

const getRows = (input) => {
  const value = input?.data ?? input;

  const rows =
    value?.months ??
    value?.monthly ??
    value?.trend ??
    value?.rows ??
    value?.items ??
    value;

  return Array.isArray(rows) ? rows : [];
};

function readPeriod(item, index, selectedMonth) {
  const raw = item.period ?? item.month ?? item.date ?? item.label;

  let year = Number(item.year);
  let month = null;

  if (typeof raw === "number" && Number.isInteger(raw)) {
    month = raw;
  } else if (typeof raw === "string") {
    const iso = raw.match(/^(\d{4})-(\d{1,2})/);

    if (iso) {
      year = Number(iso[1]);
      month = Number(iso[2]);
    } else if (/^\d{1,2}$/.test(raw)) {
      month = Number(raw);
    } else {
      const short = raw.trim().slice(0, 3).toLowerCase();

      const found = monthNames.findIndex(
        (name) => name.toLowerCase() === short,
      );

      if (found >= 0) month = found + 1;
    }
  } else if (raw && typeof raw === "object") {
    year = Number(raw.year ?? year);
    month = Number(raw.month);
  }

  if (!Number.isInteger(year) || year < 1900) {
    year = Number(selectedMonth?.slice(0, 4)) || new Date().getFullYear();
  }

  if (!Number.isInteger(month) || month < 1 || month > 12) {
    return {
      key: `record-${index}`,
      label: `#${index + 1}`,
      year: null,
      month: null,
    };
  }

  return {
    key: `${year}-${String(month).padStart(2, "0")}`,
    label: monthNames[month - 1],
    year,
    month,
  };
}

function normalizeTrend(input, selectedMonth) {
  return getRows(input)
    .map((row, index) => {
      const period = readPeriod(row, index, selectedMonth);

      const income = numberOrNull(
        row.income ?? row.totalIncome ?? row.inflow ?? row.totalInflow,
      );

      const spendingRaw = numberOrNull(
        row.spending ??
          row.totalSpending ??
          row.expense ??
          row.expenses ??
          row.totalExpenses ??
          row.outflow ??
          row.totalOutflow,
      );

      const spending = spendingRaw === null ? null : Math.abs(spendingRaw);

      const reportedNet = numberOrNull(
        row.netCashFlow ?? row.cashFlow ?? row.net ?? row.netAmount,
      );

      const net =
        reportedNet ??
        (income !== null && spending !== null ? income - spending : null);

      return {
        ...period,
        income,
        spending,
        net,
      };
    })
    .filter(
      (row) => row.income !== null || row.spending !== null || row.net !== null,
    )
    .sort((a, b) => {
      if (a.year === null || b.year === null) {
        return 0;
      }

      return a.year * 12 + a.month - (b.year * 12 + b.month);
    })
    .slice(-5);
}

function OpenIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      aria-hidden="true"
    >
      <path
        d="M13 4h7v7M20 4l-9 9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d="M20 14v6H4V4h6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function CashTooltip({ active, payload }) {
  if (!active || !payload?.length) {
    return null;
  }

  const row = payload[0]?.payload;

  if (!row) return null;

  return (
    <div className="ww-finance-tooltip">
      <strong>
        {row.label} {row.year ?? ""}
      </strong>

      <span>Income: {currency(row.income)}</span>
      <span>Expenses: {currency(row.spending)}</span>
      <span>Net cash flow: {currency(row.net)}</span>
    </div>
  );
}

export default function MonthlyTrendChart({
  data,
  selectedMonth,
  onMonthSelect,
}) {
  const rows = useMemo(
    () => normalizeTrend(data, selectedMonth),
    [data, selectedMonth],
  );

  const [expanded, setExpanded] = useState(false);
  const [selectedKey, setSelectedKey] = useState(null);

  const gradientId = useId().replace(/:/g, "");

  const selected =
    rows.find((row) => row.key === selectedKey) ?? rows.at(-1) ?? null;

  useEffect(() => {
    if (!expanded) return;

    const onKey = (event) => {
      if (event.key === "Escape") {
        setExpanded(false);
      }
    };

    document.addEventListener("keydown", onKey);

    return () => {
      document.removeEventListener("keydown", onKey);
    };
  }, [expanded]);

  const openMonth = (row) => {
    setSelectedKey(row.key);
    setExpanded(true);
  };

  return (
    <section
      className="dashboard-card dashboard-cashflow-card ww-cf-card"
      id="dashboard-cashflow"
    >
      <header className="dashboard-card-header dashboard-card-header-filled ww-finance-header">
        <h2>Cash flow</h2>

        <button
          type="button"
          className="ww-finance-open"
          onClick={() => setExpanded(true)}
          aria-label="View cash flow details"
          title="View cash flow details"
        >
          <OpenIcon />
        </button>
      </header>

      {rows.length === 0 ? (
        <div className="ww-cf-empty">
          No cash-flow history available for this period.
        </div>
      ) : (
        <div className="ww-cf-content">
          <div
            className="ww-cf-chart"
            aria-label="Monthly net cash flow and expenses. Select a month below for details."
          >
            <ResponsiveContainer width="100%" height={142}>
              <AreaChart
                data={rows}
                margin={{
                  top: 12,
                  right: 5,
                  left: 5,
                  bottom: 0,
                }}
                onClick={(state) => {
                  const index = Number(state?.activeTooltipIndex);

                  if (Number.isInteger(index) && rows[index]) {
                    openMonth(rows[index]);
                  }
                }}
              >
                <defs>
                  <linearGradient
                    id={`${gradientId}-spending`}
                    x1="0"
                    y1="0"
                    x2="0"
                    y2="1"
                  >
                    <stop offset="0%" stopColor="#674051" stopOpacity={0.34} />

                    <stop
                      offset="100%"
                      stopColor="#674051"
                      stopOpacity={0.03}
                    />
                  </linearGradient>

                  <linearGradient
                    id={`${gradientId}-cash`}
                    x1="0"
                    y1="0"
                    x2="0"
                    y2="1"
                  >
                    <stop offset="0%" stopColor="#0dd1cc" stopOpacity={0.26} />

                    <stop
                      offset="100%"
                      stopColor="#0dd1cc"
                      stopOpacity={0.02}
                    />
                  </linearGradient>
                </defs>

                <Tooltip
                  content={<CashTooltip />}
                  cursor={{
                    stroke: "#317782",
                    strokeDasharray: "3 4",
                  }}
                />

                <Area
                  dataKey="spending"
                  type="monotone"
                  stroke="#594152"
                  strokeWidth={1.5}
                  fill={`url(#${gradientId}-spending)`}
                  connectNulls={false}
                  dot={false}
                  activeDot={{ r: 4 }}
                  isAnimationActive={false}
                />

                <Area
                  dataKey="net"
                  type="monotone"
                  stroke="#11d0c7"
                  strokeWidth={2.2}
                  fill={`url(#${gradientId}-cash)`}
                  connectNulls={false}
                  dot={{
                    r: 2,
                    strokeWidth: 0,
                    fill: "#11d0c7",
                  }}
                  activeDot={{ r: 5 }}
                  isAnimationActive={false}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>

          <div className="ww-cf-months" aria-label="View a cash-flow month">
            {rows.map((row) => (
              <button
                key={row.key}
                type="button"
                onClick={() => openMonth(row)}
                title={`Cash flow for ${row.label} ${row.year ?? ""}`}
              >
                {row.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {expanded &&
        createPortal(
          <div
            className="ww-finance-overlay"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget) {
                setExpanded(false);
              }
            }}
          >
            <aside
              className="ww-finance-drawer"
              role="dialog"
              aria-modal="true"
              aria-labelledby="ww-cf-drawer-title"
            >
              <div className="ww-finance-drawer-head">
                <div>
                  <small>WALLET WISE AI</small>

                  <h2 id="ww-cf-drawer-title">Cash flow details</h2>
                </div>

                <button
                  type="button"
                  onClick={() => setExpanded(false)}
                  aria-label="Close cash flow details"
                >
                  ×
                </button>
              </div>

              <div className="ww-finance-drawer-body">
                {rows.length === 0 ? (
                  <p>No cash-flow history was returned.</p>
                ) : (
                  <>
                    <p className="ww-finance-muted">
                      Select a month to inspect actual income, spending and net
                      cash flow.
                    </p>

                    <div className="ww-cf-period-list">
                      {rows.map((row) => (
                        <button
                          type="button"
                          key={row.key}
                          className={
                            selected?.key === row.key ? "is-selected" : ""
                          }
                          onClick={() => setSelectedKey(row.key)}
                        >
                          <span>
                            {row.label} {row.year ?? ""}
                          </span>

                          <strong>{currency(row.net)}</strong>
                        </button>
                      ))}
                    </div>

                    {selected && (
                      <div className="ww-finance-stats">
                        <h3>
                          {selected.label} {selected.year ?? ""}
                        </h3>

                        <div>
                          <span>Income</span>
                          <strong>{currency(selected.income)}</strong>
                        </div>

                        <div>
                          <span>Expenses</span>
                          <strong>{currency(selected.spending)}</strong>
                        </div>

                        <div>
                          <span>Net cash flow</span>
                          <strong>{currency(selected.net)}</strong>
                        </div>

                        {onMonthSelect && selected.year && selected.month && (
                          <button
                            type="button"
                            className="ww-finance-primary"
                            onClick={() => {
                              onMonthSelect(selected.key);
                              setExpanded(false);
                            }}
                          >
                            View this month on dashboard
                          </button>
                        )}
                      </div>
                    )}
                  </>
                )}
              </div>
            </aside>
          </div>,
          document.body,
        )}
    </section>
  );
}
