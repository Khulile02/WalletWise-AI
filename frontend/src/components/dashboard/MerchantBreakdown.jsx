import { useMemo, useState, useEffect } from "react";
import { createPortal } from "react-dom";
import "./FinancialWidgets.css";

const amount = (value) => {
  if (value === null || value === undefined || value === "") {
    return null;
  }

  const parsed = Number(value);

  return Number.isFinite(parsed) ? parsed : null;
};

const money = (value) =>
  value === null
    ? "—"
    : new Intl.NumberFormat("en-ZA", {
        style: "currency",
        currency: "ZAR",
        maximumFractionDigits: 2,
      }).format(value);

const nameOf = (value) =>
  typeof value === "string" ? value : (value?.name ?? null);

const sourceRows = (input) => {
  const data = input?.data ?? input;

  if (Array.isArray(data)) return data;

  return data?.merchants ?? data?.items ?? data?.rows ?? [];
};

function StoreIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M3 10 5 4h14l2 6-2 3H5l-2-3Z" />
      <path d="M5 13v8h14v-8M9 21v-6h6v6" />
    </svg>
  );
}

export default function MerchantBreakdown({ merchants }) {
  const [sort, setSort] = useState("highest");
  const [showAll, setShowAll] = useState(false);
  const [selected, setSelected] = useState(null);

  const rows = useMemo(() => {
    const list = sourceRows(merchants);

    if (!Array.isArray(list)) return [];

    return list
      .map((item, index) => {
        const spent = amount(
          item?.totalSpent ??
            item?.totalSpending ??
            item?.spent ??
            item?.amount ??
            item?.total ??
            item?.totalAmount,
        );

        const count = amount(
          item?.transactionCount ??
            item?.count ??
            item?.transactionsCount ??
            (typeof item?.transactions === "number" ? item.transactions : null),
        );

        return {
          key:
            item?.merchantId ??
            item?.id ??
            `${index}-${
              nameOf(item?.merchant) ??
              item?.merchantName ??
              item?.name ??
              "merchant"
            }`,

          name: String(
            nameOf(item?.merchant) ??
              item?.merchantName ??
              item?.name ??
              item?.label ??
              "Unknown merchant",
          ),

          spent,
          count,

          category: nameOf(item?.category) ?? item?.categoryName ?? null,
        };
      })
      .sort((a, b) =>
        sort === "highest"
          ? (b.spent ?? -1) - (a.spent ?? -1)
          : (a.spent ?? Number.POSITIVE_INFINITY) -
            (b.spent ?? Number.POSITIVE_INFINITY),
      );
  }, [merchants, sort]);

  const totalListed = rows.reduce(
    (sum, item) => sum + Math.max(item.spent ?? 0, 0),
    0,
  );

  const visible = showAll ? rows : rows.slice(0, 4);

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
    <div className="ww-fw ww-fw-merchants">
      {/* HEADER DETAILS */}

      <div className="ww-fw-meta">
        <span>
          <StoreIcon />
          <strong>{rows.length}</strong>
          merchants
        </span>

        <button
          type="button"
          onClick={() =>
            setSort((current) => (current === "highest" ? "lowest" : "highest"))
          }
          title="Change spending sort order"
        >
          {sort === "highest" ? "Highest first ↓" : "Lowest first ↑"}
        </button>
      </div>

      {/* MERCHANT LIST */}

      {rows.length === 0 ? (
        <p className="ww-fw-empty">
          No merchant spending found for the selected month.
        </p>
      ) : (
        <div className="ww-fw-stack">
          {visible.map((item) => {
            const share =
              totalListed > 0 && item.spent !== null
                ? Math.max(0, (item.spent / totalListed) * 100)
                : 0;

            return (
              <button
                type="button"
                className="ww-fw-merchant-row"
                key={item.key}
                onClick={() => setSelected(item)}
                title={`View ${item.name} details`}
              >
                <span className="ww-fw-merchant-icon">
                  <StoreIcon />
                </span>

                <span className="ww-fw-merchant-info">
                  <span className="ww-fw-name">{item.name}</span>

                  <span className="ww-fw-progress">
                    <i
                      style={{
                        width: `${Math.min(100, share)}%`,
                      }}
                    />
                  </span>
                </span>

                <span className="ww-fw-amount">{money(item.spent)}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* VIEW ALL */}

      {rows.length > 4 && (
        <button
          type="button"
          className="ww-fw-more"
          onClick={() => setShowAll((current) => !current)}
        >
          {showAll
            ? "Show fewer merchants"
            : `View all ${rows.length} merchants`}
        </button>
      )}

      {/* MERCHANT DETAILS */}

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
              aria-label={`${selected.name} spending details`}
            >
              <div className="ww-fw-drawer-head">
                <h2>{selected.name}</h2>

                <button
                  type="button"
                  aria-label="Close merchant details"
                  onClick={() => setSelected(null)}
                >
                  ×
                </button>
              </div>

              <div className="ww-fw-drawer-content">
                <p className="ww-fw-eyebrow">
                  Merchant spending · selected month
                </p>

                <strong className="ww-fw-big-money">
                  {money(selected.spent)}
                </strong>

                <dl className="ww-fw-details">
                  <div>
                    <dt>Merchant</dt>
                    <dd>{selected.name}</dd>
                  </div>

                  <div>
                    <dt>Transactions</dt>
                    <dd>{selected.count ?? "Not provided"}</dd>
                  </div>

                  <div>
                    <dt>Average per transaction</dt>
                    <dd>
                      {selected.count > 0 && selected.spent !== null
                        ? money(selected.spent / selected.count)
                        : "—"}
                    </dd>
                  </div>

                  <div>
                    <dt>Share of listed merchant spend</dt>
                    <dd>
                      {totalListed > 0 && selected.spent !== null
                        ? `${((selected.spent / totalListed) * 100).toFixed(
                            1,
                          )}%`
                        : "—"}
                    </dd>
                  </div>

                  {selected.category && (
                    <div>
                      <dt>Category</dt>
                      <dd>{selected.category}</dd>
                    </div>
                  )}
                </dl>

                <p className="ww-fw-note">
                  Amounts reflect the merchant summary returned by your
                  dashboard API.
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
