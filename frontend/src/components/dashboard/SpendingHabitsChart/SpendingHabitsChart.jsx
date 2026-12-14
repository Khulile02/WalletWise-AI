import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { createPortal } from "react-dom";

import { getMonthlyFinancialPlan } from "../../../features/dashboard/dashboard.api.js";
import { getCategoryColor } from "./categoryColors.js";

import "./SpendingHabitsChart.css";

// ======================================================
// CONFIGURATION
// ======================================================

const MONTHS = [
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

const CHART_HEIGHT = 160;

// FIXED Y-AXIS — NEVER EXPANDS

const AXIS_MIN = -200;
const AXIS_MAX = 200;

const AXIS_TICKS = [200, 150, 100, 50, 0, -50, -100, -150, -200];

const MARGIN = {
  top: 10,
  right: 10,
  bottom: 10,
  left: 52,
};

const FALLBACK_COLORS = [
  "#00d68c",
  "#13b8d0",
  "#5999ef",
  "#ec72b1",
  "#eebc68",
  "#a78bfa",
  "#37d5b2",
  "#fa8467",
  "#94b8da",
  "#d2da65",
];

// ======================================================
// HELPERS
// ======================================================

const pad = (value) => String(value).padStart(2, "0");

const keyOf = (value) =>
  String(value ?? "")
    .trim()
    .toLowerCase();

const toNumber = (value) => {
  if (value === null || value === undefined || value === "") {
    return null;
  }

  const number = Number(value);

  return Number.isFinite(number) ? number : null;
};

const money = (value) =>
  value === null || value === undefined
    ? "Unavailable"
    : new Intl.NumberFormat("en-ZA", {
        style: "currency",
        currency: "ZAR",
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }).format(value);

// Clamp visual values only.
// Actual financial values remain unchanged.

const clampValue = (value) => Math.max(AXIS_MIN, Math.min(AXIS_MAX, value));

function formatPercentage(value, decimals = 0) {
  if (!Number.isFinite(value)) {
    return "Unavailable";
  }

  const rounded = Number(value.toFixed(decimals));

  if (rounded === 0) return "0%";

  return `${rounded > 0 ? "+" : ""}${rounded}%`;
}

function getCurrentPeriod() {
  const parts = new Intl.DateTimeFormat("en-ZA", {
    timeZone: "Africa/Johannesburg",
    year: "numeric",
    month: "numeric",
  }).formatToParts(new Date());

  return {
    year: Number(parts.find((part) => part.type === "year")?.value),
    month: Number(parts.find((part) => part.type === "month")?.value),
  };
}

function unwrap(response) {
  if (response?.budget) return response;

  return response?.data?.data ?? response?.data ?? response;
}

function nameOf(allocation) {
  const category = allocation?.category;

  return String(
    (typeof category === "string" ? category : category?.name) ??
      allocation?.categoryName ??
      allocation?.name ??
      "",
  ).trim();
}

// ======================================================
// MONTHLY BUDGET ALLOCATIONS
//
// 0%    = On budget
// -100% = No spending
// +100% = Twice the budget
// +200% = Three times the budget
//
// The actual variance is never capped here.
// ======================================================

function readAllocations(plan) {
  const source = plan?.budget?.allocations;

  if (!Array.isArray(source)) {
    return [];
  }

  const grouped = new Map();

  for (const allocation of source) {
    const name = nameOf(allocation);

    if (!name) continue;

    const key = keyOf(name);

    const planned = toNumber(allocation.planned);

    const spent = toNumber(allocation.spent);

    const apiPercentage = toNumber(allocation.percentageUsed);

    if (!grouped.has(key)) {
      grouped.set(key, {
        key,
        name,
        planned: 0,
        spent: 0,
        count: 0,
        plannedCount: 0,
        spentCount: 0,
        apiPercentage: null,
      });
    }

    const record = grouped.get(key);

    record.count += 1;

    if (planned !== null && planned >= 0) {
      record.planned += planned;
      record.plannedCount += 1;
    }

    if (spent !== null && spent >= 0) {
      record.spent += spent;
      record.spentCount += 1;
    }

    if (apiPercentage !== null) {
      record.apiPercentage = apiPercentage;
    }
  }

  return [...grouped.values()].map((row) => {
    const planned = row.plannedCount === row.count ? row.planned : null;

    const spent = row.spentCount === row.count ? row.spent : null;

    const percentageUsed =
      planned === 0
        ? null
        : planned !== null && planned > 0 && spent !== null
          ? (spent / planned) * 100
          : row.count === 1
            ? row.apiPercentage
            : null;

    const variance = Number.isFinite(percentageUsed)
      ? percentageUsed - 100
      : null;

    return {
      key: row.key,
      name: row.name,
      planned,
      spent,

      percentageUsed: Number.isFinite(percentageUsed)
        ? Number(percentageUsed.toFixed(1))
        : null,

      variance: Number.isFinite(variance) ? Number(variance.toFixed(1)) : null,
    };
  });
}

// ======================================================
// SAVED CATEGORY PREFERENCES
// ======================================================

function readSelection(storageKey) {
  try {
    const value = JSON.parse(localStorage.getItem(storageKey) ?? "null");

    return Array.isArray(value)
      ? value.filter((key) => typeof key === "string").map(keyOf)
      : null;
  } catch {
    return null;
  }
}

// ======================================================
// CATEGORY COLOURS
// ======================================================

function buildSeries(categories) {
  const usedColors = new Set();

  return categories.map((category, index) => {
    let color = getCategoryColor(category.name);

    if (!color || usedColors.has(String(color).toLowerCase())) {
      color =
        FALLBACK_COLORS.find((item) => !usedColors.has(item.toLowerCase())) ??
        FALLBACK_COLORS[index % FALLBACK_COLORS.length];
    }

    usedColors.add(String(color).toLowerCase());

    return {
      ...category,
      dataKey: `series${index}`,
      color,
    };
  });
}

// ======================================================
// CATEGORY EDITOR
// ======================================================

function CategoryEditor({ categories, selected, onSave, onClose }) {
  const [draft, setDraft] = useState(selected);

  const dialogRef = useRef(null);
  const closeRef = useRef(null);

  useEffect(() => {
    const previousFocus = document.activeElement;

    const previousOverflow = document.body.style.overflow;

    document.body.style.overflow = "hidden";

    closeRef.current?.focus();

    const handleKeyDown = (event) => {
      if (event.key === "Escape") {
        onClose();
        return;
      }

      if (event.key !== "Tab") return;

      const controls = Array.from(
        dialogRef.current?.querySelectorAll(
          "button:not(:disabled), input:not(:disabled)",
        ) ?? [],
      );

      if (!controls.length) return;

      const first = controls[0];
      const last = controls.at(-1);

      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;

      document.removeEventListener("keydown", handleKeyDown);

      previousFocus?.focus?.();
    };
  }, [onClose]);

  const toggleCategory = (key, checked) => {
    setDraft((previous) =>
      checked
        ? [...new Set([...previous, key])]
        : previous.filter((item) => item !== key),
    );
  };

  return createPortal(
    <div
      className="ww-sh-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <section
        ref={dialogRef}
        className="ww-sh-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="ww-sh-dialog-title"
      >
        <div className="ww-sh-dialog-header">
          <div>
            <h3 id="ww-sh-dialog-title">Spending categories</h3>

            <p>Choose which categories to display.</p>
          </div>

          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Close editor"
          >
            ×
          </button>
        </div>

        <div className="ww-sh-selection-tools">
          <button
            type="button"
            onClick={() => setDraft(categories.map((item) => item.key))}
          >
            Select all
          </button>

          <button type="button" onClick={() => setDraft([])}>
            Clear
          </button>
        </div>

        <div className="ww-sh-category-options">
          {categories.map((category) => (
            <label className="ww-sh-option" key={category.key}>
              <input
                type="checkbox"
                checked={draft.includes(category.key)}
                onChange={(event) =>
                  toggleCategory(category.key, event.target.checked)
                }
              />

              <span
                className="ww-sh-legend-dot"
                style={{
                  backgroundColor: getCategoryColor(category.name),
                }}
              />

              <span>{category.name}</span>
            </label>
          ))}

          {categories.length === 0 && (
            <p className="ww-sh-empty-editor">
              No budget categories available.
            </p>
          )}
        </div>

        <div className="ww-sh-dialog-actions">
          <button type="button" className="ww-sh-cancel" onClick={onClose}>
            Cancel
          </button>

          <button
            type="button"
            className="ww-sh-save"
            disabled={draft.length === 0}
            onClick={() => onSave(draft)}
          >
            Save
          </button>
        </div>
      </section>
    </div>,
    document.body,
  );
}

// ======================================================
// NATIVE SVG CHART
//
// Permanently fixed between -200% and +200%.
// ======================================================

function SpendingGraph({ chartData, series, selectedMonth }) {
  const containerRef = useRef(null);

  const [width, setWidth] = useState(480);

  const [hoveredIndex, setHoveredIndex] = useState(null);

  // ====================================================
  // RESPONSIVE WIDTH
  // ====================================================

  useEffect(() => {
    const element = containerRef.current;

    if (!element) return;

    const updateWidth = () => {
      const measuredWidth = element.getBoundingClientRect().width;

      if (measuredWidth > 0) {
        setWidth(Math.round(measuredWidth));
      }
    };

    updateWidth();

    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", updateWidth);

      return () => {
        window.removeEventListener("resize", updateWidth);
      };
    }

    const observer = new ResizeObserver(updateWidth);

    observer.observe(element);

    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    setHoveredIndex(null);
  }, [selectedMonth, chartData]);

  // ====================================================
  // GRAPH DIMENSIONS
  // ====================================================

  const height = CHART_HEIGHT;

  const plotWidth = Math.max(1, width - MARGIN.left - MARGIN.right);

  const plotHeight = height - MARGIN.top - MARGIN.bottom;

  const monthWidth = plotWidth / 12;

  // Always 400 percentage points.
  // Never calculated from the actual data.

  const yRange = AXIS_MAX - AXIS_MIN;

  const getX = (index) => MARGIN.left + monthWidth * (index + 0.5);

  // CRITICAL:
  // Cap the visual coordinate, not the actual value.

  const getY = (value) => {
    const visualValue = clampValue(value);

    return (
      MARGIN.top + plotHeight - ((visualValue - AXIS_MIN) / yRange) * plotHeight
    );
  };

  const zeroY = getY(0);

  const selectedIndex = Number(selectedMonth?.slice(5, 7)) - 1;

  const selectedX =
    selectedIndex >= 0 && selectedIndex < 12 ? getX(selectedIndex) : null;

  // ====================================================
  // BUILD CATEGORY LINES
  // ====================================================

  const paths = series.map((line) => {
    const points = chartData
      .map((row, index) => {
        const value = row[line.dataKey];

        if (!Number.isFinite(value)) {
          return null;
        }

        return {
          index,

          // Actual percentage.
          value,

          // Displayed percentage.
          visualValue: clampValue(value),

          isAboveMaximum: value > AXIS_MAX,

          isBelowMinimum: value < AXIS_MIN,

          x: getX(index),
          y: getY(value),
        };
      })
      .filter(Boolean);

    const path = points
      .map(
        (point, index) =>
          `${index === 0 ? "M" : "L"} ` + `${point.x} ${point.y}`,
      )
      .join(" ");

    return {
      ...line,
      points,
      path,
    };
  });

  // ====================================================
  // TOOLTIP
  // ====================================================

  const hoveredRow = hoveredIndex === null ? null : chartData[hoveredIndex];

  const tooltipSeries = hoveredRow
    ? series.filter((line) => Number.isFinite(hoveredRow[line.dataKey]))
    : [];

  const tooltipWidth = Math.min(260, Math.max(width - 16, 1));

  const tooltipLeft =
    hoveredIndex === null
      ? 0
      : Math.max(
          8,
          Math.min(getX(hoveredIndex) + 10, width - tooltipWidth - 8),
        );

  // ====================================================
  // RENDER SVG
  // ====================================================

  return (
    <div
      ref={containerRef}
      className="ww-sh-plot"
      onMouseLeave={() => setHoveredIndex(null)}
    >
      <svg
        className="ww-sh-svg"
        width="100%"
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label="Budget variance from minus 200 percent to plus 200 percent. Zero means on budget. Out-of-range values are capped visually."
      >
        {/* OVER-BUDGET AREA */}

        <rect
          x={MARGIN.left}
          y={MARGIN.top}
          width={plotWidth}
          height={zeroY - MARGIN.top}
          fill="#ff4545"
          opacity={0.025}
          pointerEvents="none"
        />

        {/* UNDER-BUDGET AREA */}

        <rect
          x={MARGIN.left}
          y={zeroY}
          width={plotWidth}
          height={height - MARGIN.bottom - zeroY}
          fill="#00d68c"
          opacity={0.025}
          pointerEvents="none"
        />

        {/* FIXED Y-AXIS */}

        {AXIS_TICKS.map((tick) => {
          const y = getY(tick);
          const isZero = tick === 0;

          return (
            <g key={tick}>
              <text
                x={MARGIN.left - 8}
                y={y}
                textAnchor="end"
                dominantBaseline="middle"
                fill={isZero ? "#ffffff" : "#bfd2db"}
                fontSize={10}
                fontWeight={isZero ? 650 : 400}
                pointerEvents="none"
              >
                {formatPercentage(tick)}
              </text>

              {!isZero && (
                <line
                  x1={MARGIN.left}
                  x2={width - MARGIN.right}
                  y1={y}
                  y2={y}
                  className="ww-sh-grid-line"
                />
              )}
            </g>
          );
        })}

        {/* ZERO LINE — ALWAYS CENTRED */}

        <line
          x1={MARGIN.left}
          x2={width - MARGIN.right}
          y1={zeroY}
          y2={zeroY}
          stroke="#93b7c7"
          strokeWidth={1.5}
          opacity={0.85}
          vectorEffect="non-scaling-stroke"
          pointerEvents="none"
        />

        {/* SELECTED MONTH */}

        {selectedX !== null && (
          <line
            x1={selectedX}
            x2={selectedX}
            y1={MARGIN.top}
            y2={height - MARGIN.bottom}
            className="ww-sh-selected-line"
          />
        )}

        {/* CATEGORY LINES */}

        {paths.map((line) => (
          <g key={line.key}>
            {line.points.length > 1 && (
              <path
                d={line.path}
                fill="none"
                stroke={line.color}
                strokeWidth={2.2}
                strokeLinecap="round"
                strokeLinejoin="round"
                className="ww-sh-category-line"
              />
            )}

            {/* DATA POINTS */}

            {line.points.map((point) => {
              const isCapped = point.isAboveMaximum || point.isBelowMinimum;

              const isHovered = hoveredIndex === point.index;

              return (
                <g key={point.index}>
                  <circle
                    cx={point.x}
                    cy={point.y}
                    r={isHovered ? 4.5 : 3}
                    fill={line.color}
                    stroke={isHovered || isCapped ? "#ffffff" : "none"}
                    strokeWidth={1}
                  >
                    <title>
                      {line.name}: {formatPercentage(point.value, 1)}
                    </title>
                  </circle>

                  {/* UPWARD MARKER:
                      Actual value exceeds +200%. */}

                  {point.isAboveMaximum && (
                    <path
                      d={
                        `M ${point.x - 3} ${point.y + 1} ` +
                        `L ${point.x} ${point.y - 5} ` +
                        `L ${point.x + 3} ${point.y + 1}`
                      }
                      fill="none"
                      stroke={line.color}
                      strokeWidth={1.5}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  )}

                  {/* DOWNWARD MARKER:
                      Actual value is below -200%. */}

                  {point.isBelowMinimum && (
                    <path
                      d={
                        `M ${point.x - 3} ${point.y - 1} ` +
                        `L ${point.x} ${point.y + 5} ` +
                        `L ${point.x + 3} ${point.y - 1}`
                      }
                      fill="none"
                      stroke={line.color}
                      strokeWidth={1.5}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  )}
                </g>
              );
            })}
          </g>
        ))}

        {/* HOVER INDICATOR */}

        {hoveredIndex !== null && (
          <line
            x1={getX(hoveredIndex)}
            x2={getX(hoveredIndex)}
            y1={MARGIN.top}
            y2={height - MARGIN.bottom}
            className="ww-sh-hover-line"
          />
        )}

        {/* MONTH INTERACTION AREAS */}

        {MONTHS.map((month, index) => (
          <rect
            key={month}
            x={MARGIN.left + index * monthWidth}
            y={0}
            width={monthWidth}
            height={height}
            fill="transparent"
            onMouseEnter={() => setHoveredIndex(index)}
            onTouchStart={() => setHoveredIndex(index)}
            onClick={() => setHoveredIndex(index)}
          />
        ))}
      </svg>

      {/* TOOLTIP — ACTUAL UNCAPPED VALUES */}

      {hoveredRow && tooltipSeries.length > 0 && (
        <div
          className="ww-sh-tooltip"
          style={{
            left: tooltipLeft,
            width: tooltipWidth,
          }}
        >
          <strong className="ww-sh-tooltip-title">{hoveredRow.month}</strong>

          {tooltipSeries.map((line) => {
            const variance = hoveredRow[line.dataKey];

            const spent = hoveredRow[`${line.dataKey}Spent`];

            const budget = hoveredRow[`${line.dataKey}Budget`];

            const isCapped = variance > AXIS_MAX || variance < AXIS_MIN;

            const varianceColor =
              variance > 0 ? "#ff616c" : variance < 0 ? "#00df81" : "#bfd2db";

            const status =
              variance > 0
                ? "Over budget"
                : variance < 0
                  ? "Under budget"
                  : "On budget";

            return (
              <div key={line.key} className="ww-sh-tooltip-row">
                <div className="ww-sh-tooltip-heading">
                  <span
                    className="ww-sh-legend-dot"
                    style={{
                      backgroundColor: line.color,
                    }}
                  />

                  <span>{line.name}</span>

                  <strong
                    style={{
                      color: varianceColor,
                    }}
                  >
                    {formatPercentage(variance, 1)}
                  </strong>
                </div>

                <span className="ww-sh-tooltip-amount">
                  {money(spent)}
                  {" / "}
                  {money(budget)}
                </span>

                <span
                  className="ww-sh-tooltip-amount"
                  style={{
                    color: varianceColor,
                  }}
                >
                  {status}

                  {isCapped && ` · Outside chart range`}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ======================================================
// MAIN SPENDING HABITS COMPONENT
// ======================================================

export default function SpendingHabitsChart({
  selectedMonth,
  onMonthSelect,
  userId = "default",
}) {
  const currentPeriod = getCurrentPeriod();

  const year = Number(selectedMonth?.slice(0, 4) ?? currentPeriod.year);

  const storageKey = `walletwise:spending-lines:v1:${userId}`;

  // ====================================================
  // STATE
  // ====================================================

  const [selectedKeys, setSelectedKeys] = useState(() =>
    readSelection(storageKey),
  );

  const [hiddenKeys, setHiddenKeys] = useState([]);

  const [editing, setEditing] = useState(false);

  const [monthlyData, setMonthlyData] = useState([]);

  const [loading, setLoading] = useState(true);

  const [failedMonths, setFailedMonths] = useState(0);

  // ====================================================
  // RESTORE CATEGORY PREFERENCES
  // ====================================================

  useEffect(() => {
    setSelectedKeys(readSelection(storageKey));

    setHiddenKeys([]);
  }, [storageKey]);

  // ====================================================
  // LOAD ANNUAL BUDGET HISTORY
  // ====================================================

  useEffect(() => {
    let active = true;

    async function loadBudgetHistory() {
      setLoading(true);
      setFailedMonths(0);
      setMonthlyData([]);

      const now = getCurrentPeriod();

      const finalMonth =
        year < now.year ? 12 : year === now.year ? now.month : 0;

      const records = MONTHS.map((label, index) => ({
        month: index + 1,
        label,
        available: false,
        allocations: [],
      }));

      let failures = 0;

      // Load four months at a time.

      for (let start = 1; start <= finalMonth; start += 4) {
        const count = Math.min(4, finalMonth - start + 1);

        const batch = Array.from(
          { length: count },
          (_, index) => start + index,
        );

        const results = await Promise.allSettled(
          batch.map((month) => getMonthlyFinancialPlan(year, month)),
        );

        if (!active) return;

        results.forEach((result, index) => {
          const record = records[batch[index] - 1];

          if (result.status !== "fulfilled") {
            failures += 1;
            return;
          }

          const plan = unwrap(result.value);

          if (Array.isArray(plan?.budget?.allocations)) {
            record.available = true;

            record.allocations = readAllocations(plan);
          } else {
            failures += 1;
          }
        });
      }

      if (!active) return;

      setMonthlyData(records);
      setFailedMonths(failures);
      setLoading(false);
    }

    loadBudgetHistory();

    return () => {
      active = false;
    };
  }, [year, userId]);

  // ====================================================
  // CATEGORY CATALOGUE
  // ====================================================

  const categories = useMemo(() => {
    const catalog = new Map();

    for (const record of monthlyData) {
      for (const allocation of record.allocations) {
        if (!catalog.has(allocation.key)) {
          catalog.set(allocation.key, {
            key: allocation.key,
            name: allocation.name,
            annualSpent: 0,
          });
        }

        catalog.get(allocation.key).annualSpent += allocation.spent ?? 0;
      }
    }

    return [...catalog.values()].sort(
      (a, b) => b.annualSpent - a.annualSpent || a.name.localeCompare(b.name),
    );
  }, [monthlyData]);

  // ====================================================
  // SELECTED CATEGORIES
  // ====================================================

  const visibleCategories = useMemo(() => {
    const defaultKeys = categories.slice(0, 3).map((item) => item.key);

    const allowed = new Set(selectedKeys ?? defaultKeys);

    return categories.filter((item) => allowed.has(item.key));
  }, [categories, selectedKeys]);

  // ====================================================
  // CHART SERIES
  // ====================================================

  const series = useMemo(
    () => buildSeries(visibleCategories),
    [visibleCategories],
  );

  const activeSeries = useMemo(
    () => series.filter((line) => !hiddenKeys.includes(line.key)),
    [series, hiddenKeys],
  );

  // ====================================================
  // BUILD ACTUAL CHART DATA
  //
  // Keep all actual percentages.
  // Visual capping happens inside SpendingGraph.
  // ====================================================

  const chartData = useMemo(
    () =>
      MONTHS.map((month, index) => {
        const record = monthlyData[index];

        const allocations = new Map(
          (record?.allocations ?? []).map((allocation) => [
            allocation.key,
            allocation,
          ]),
        );

        const point = {
          month,
          monthNumber: index + 1,
        };

        for (const line of series) {
          const allocation = allocations.get(line.key);

          point[line.dataKey] = record?.available
            ? (allocation?.variance ?? null)
            : null;

          point[`${line.dataKey}Spent`] = allocation?.spent ?? null;

          point[`${line.dataKey}Budget`] = allocation?.planned ?? null;

          point[`${line.dataKey}Used`] = allocation?.percentageUsed ?? null;
        }

        return point;
      }),
    [monthlyData, series],
  );

  // ====================================================
  // CHECK FOR VALID DATA
  // ====================================================

  const hasPoints = useMemo(
    () =>
      chartData.some((point) =>
        activeSeries.some((line) => Number.isFinite(point[line.dataKey])),
      ),
    [chartData, activeSeries],
  );

  // ====================================================
  // CATEGORY ACTIONS
  // ====================================================

  const closeEditor = useCallback(() => {
    setEditing(false);
  }, []);

  const saveSelection = (keys) => {
    setSelectedKeys(keys);
    setHiddenKeys([]);

    try {
      localStorage.setItem(storageKey, JSON.stringify(keys));
    } catch (error) {
      console.warn("Could not save spending preferences:", error);
    }

    setEditing(false);
  };

  const toggleCategory = (key) => {
    setHiddenKeys((current) =>
      current.includes(key)
        ? current.filter((item) => item !== key)
        : [...current, key],
    );
  };

  // ====================================================
  // RENDER
  // ====================================================

  return (
    <div className="ww-sh-root">
      {/* TOOLBAR */}

      <div className="ww-sh-toolbar">
        <div className="ww-sh-legend">
          {!loading &&
            series.map((line) => (
              <button
                key={line.key}
                type="button"
                className={`ww-sh-legend-item ${
                  hiddenKeys.includes(line.key) ? "is-hidden" : ""
                }`}
                aria-pressed={!hiddenKeys.includes(line.key)}
                onClick={() => toggleCategory(line.key)}
                title={line.name}
              >
                <span
                  className="ww-sh-legend-dot"
                  style={{
                    backgroundColor: line.color,
                  }}
                />

                <span>{line.name}</span>
              </button>
            ))}
        </div>

        <button
          type="button"
          className="ww-sh-edit"
          disabled={loading}
          onClick={() => setEditing(true)}
          aria-label="Choose spending categories"
          title="Choose spending categories"
        >
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M12 20h9" />

            <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L9 17l-4 1 1-4Z" />
          </svg>
          Edit
        </button>
      </div>

      {/* SPENDING GRAPH */}

      <div className="ww-sh-overflow">
        {loading ? (
          <div className="ww-sh-message" role="status">
            Loading...
          </div>
        ) : hasPoints ? (
          <SpendingGraph
            chartData={chartData}
            series={activeSeries}
            selectedMonth={selectedMonth}
          />
        ) : (
          <div className="ww-sh-message">
            {series.length > 0 && activeSeries.length === 0
              ? "Select a category"
              : failedMonths > 0
                ? "Budget history unavailable"
                : "No budget data available"}
          </div>
        )}

        {/* MONTH SELECTOR */}

        <div
          className="ww-sh-months"
          role="group"
          aria-label="Select dashboard month"
        >
          {MONTHS.map((label, index) => {
            const month = index + 1;

            const value = `${year}-${pad(month)}`;

            const future =
              year > currentPeriod.year ||
              (year === currentPeriod.year && month > currentPeriod.month);

            return (
              <button
                key={value}
                type="button"
                disabled={future}
                className={selectedMonth === value ? "is-selected" : ""}
                aria-pressed={selectedMonth === value}
                onClick={() => onMonthSelect?.(value)}
                title={`View ${label} ${year}`}
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>

      {/* DATA WARNING */}

      {failedMonths > 0 && (
        <span
          className="ww-sh-warning"
          role="status"
          title={`${failedMonths} months could not be loaded. Lines connect available observations across missing months.`}
        >
          {failedMonths} missing
        </span>
      )}

      {/* CATEGORY EDITOR */}

      {editing && (
        <CategoryEditor
          categories={categories}
          selected={visibleCategories.map((item) => item.key)}
          onSave={saveSelection}
          onClose={closeEditor}
        />
      )}
    </div>
  );
}
