import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import "./CashFlowGoals.css";

const asNumber = (value) =>
  value === null ||
  value === undefined ||
  value === "" ||
  !Number.isFinite(Number(value))
    ? null
    : Number(value);

const money = (value) =>
  value === null
    ? "—"
    : new Intl.NumberFormat("en-ZA", {
        style: "currency",
        currency: "ZAR",
        maximumFractionDigits: 2,
      }).format(value);

const iconType = (name) => {
  const value = name.toLowerCase();

  if (/car|vehicle|transport/.test(value)) {
    return "car";
  }

  if (/house|home|property|deposit|rent/.test(value)) {
    return "house";
  }

  if (/sav|emergency|reserve|fund/.test(value)) {
    return "savings";
  }

  return "extras";
};

function GoalIcon({ name }) {
  const type = iconType(name);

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
      {type === "car" && (
        <>
          <path d="M4 13 6 7h12l2 6v6h-3v-2H7v2H4v-6Z" />
          <path d="M4 13h16M7 16h.01M17 16h.01" />
        </>
      )}

      {type === "house" && (
        <>
          <path d="m3 11 9-8 9 8M5 10v11h14V10M10 21v-7h4v7" />
        </>
      )}

      {type === "savings" && (
        <>
          <path d="M5 6h12a3 3 0 0 1 3 3v10H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2Z" />
          <path d="M15 11h6v5h-6a2.5 2.5 0 0 1 0-5Z" />
          <path d="M7 3h8" />
        </>
      )}

      {type === "extras" && (
        <>
          <path d="m3 8 9-5 9 5-9 5-9-5ZM3 8v9l9 5 9-5V8M12 13v9" />
        </>
      )}
    </svg>
  );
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

function EditIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      aria-hidden="true"
    >
      <path d="m4 20 4.5-1 11-11a2.1 2.1 0 0 0-3-3l-11 11L4 20ZM14.5 7.5l3 3" />
      <path d="M20 14v6H4V4h7" />
    </svg>
  );
}

function normalize(goals) {
  const source = Array.isArray(goals)
    ? goals
    : Array.isArray(goals?.goals)
      ? goals.goals
      : [];

  return source.map((goal, index) => {
    const saved = asNumber(goal.currentAmount);
    const target = asNumber(goal.targetAmount);

    const computed =
      saved !== null && target !== null && target > 0
        ? (saved / target) * 100
        : null;

    const progress = computed ?? asNumber(goal.progressPercentage);

    return {
      ...goal,
      key: goal.id ?? `goal-${index}`,
      name: String(goal.name ?? "Unnamed goal"),
      saved,
      target,
      progress,
    };
  });
}

// GOALS API

// The backend supports PATCH /api/v1/goals/:id.
// If your application uses a custom authenticated API
// client, pass an onSaveGoal callback to this component.

async function saveGoalAmount(id, currentAmount) {
  const configured =
    import.meta.env.VITE_API_BASE_URL ||
    import.meta.env.VITE_API_URL ||
    "http://localhost:5000";

  const base = configured.replace(/\/+$/, "").replace(/\/api\/v1$/, "");

  const token = [
    "accessToken",
    "access_token",
    "walletwise_access_token",
    "token",
  ]
    .map((key) => window.localStorage.getItem(key))
    .find(Boolean);

  const response = await fetch(
    `${base}/api/v1/goals/${encodeURIComponent(id)}`,
    {
      method: "PATCH",
      credentials: "include",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({
        currentAmount: currentAmount.toFixed(2),
      }),
    },
  );

  const result = await response.json().catch(() => ({}));

  if (!response.ok || result?.success === false) {
    throw new Error(
      result?.message ||
        (response.status === 401
          ? "Please sign in again. This request needs your app's authenticated API client."
          : `Goal update failed (HTTP ${response.status}).`),
    );
  }

  return result;
}

// MAIN COMPONENT

export default function GoalsSummary({ goals, onGoalSaved, onSaveGoal }) {
  const [overrides, setOverrides] = useState({});

  const items = useMemo(
    () =>
      normalize(goals).map((goal) => {
        const override = overrides[goal.key];

        if (override === undefined) {
          return goal;
        }

        const progress =
          goal.target && goal.target > 0
            ? (override / goal.target) * 100
            : goal.progress;

        return {
          ...goal,
          saved: override,
          progress,
        };
      }),
    [goals, overrides],
  );

  const [drawer, setDrawer] = useState(null);
  const [selectedKey, setSelectedKey] = useState(null);
  const [savedInput, setSavedInput] = useState("");

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const selected =
    items.find((item) => item.key === selectedKey) ?? items[0] ?? null;

  // ====================================================
  // ESCAPE KEY
  // ====================================================

  useEffect(() => {
    if (!drawer) return;

    const onKey = (event) => {
      if (event.key === "Escape" && !saving) {
        setDrawer(null);
      }
    };

    document.addEventListener("keydown", onKey);

    return () => {
      document.removeEventListener("keydown", onKey);
    };
  }, [drawer, saving]);

  // ====================================================
  // OPEN DETAILS
  // ====================================================

  const openDetail = (goal) => {
    setSelectedKey(goal.key);
    setDrawer("detail");
    setError("");
    setSuccess("");
  };

  // ====================================================
  // OPEN EDITOR
  // ====================================================

  const openEdit = (goal) => {
    if (!goal?.id) return;

    setSelectedKey(goal.key);

    setSavedInput(goal.saved === null ? "" : String(goal.saved));

    setError("");
    setSuccess("");
    setDrawer("edit");
  };

  // ====================================================
  // SAVE GOAL
  // ====================================================

  const save = async (event) => {
    event.preventDefault();

    if (!selected?.id || saving) return;

    const amount = asNumber(savedInput);

    if (
      amount === null ||
      amount < 0 ||
      (selected.target !== null && amount > selected.target)
    ) {
      setError("Enter a valid saved amount between R0 and the goal target.");
      return;
    }

    try {
      setSaving(true);
      setError("");

      if (onSaveGoal) {
        await onSaveGoal(selected.id, {
          currentAmount: amount.toFixed(2),
        });
      } else {
        await saveGoalAmount(selected.id, amount);
      }

      setOverrides((current) => ({
        ...current,
        [selected.key]: amount,
      }));

      setSuccess("Saved to the backend.");

      try {
        await onGoalSaved?.();
      } catch (refreshError) {
        console.warn(
          "Goal saved, but refreshing the dashboard failed:",
          refreshError,
        );
      }

      setDrawer("detail");
    } catch (saveError) {
      setError(saveError?.message || "Unable to save the goal.");
    } finally {
      setSaving(false);
    }
  };

  // ====================================================
  // RENDER
  // ====================================================

  return (
    <section
      className="dashboard-card dashboard-goals-card ww-goals-card"
      id="dashboard-goals"
    >
      {/* HEADER */}

      <header className="dashboard-card-header dashboard-card-header-filled ww-finance-header">
        <h2>Goals</h2>

        <button
          type="button"
          className="ww-finance-open"
          onClick={() => {
            setDrawer("overview");
            setError("");
            setSuccess("");
          }}
          aria-label="View all goals"
          title="View all goals"
        >
          <OpenIcon />
        </button>
      </header>

      {/* GOAL LIST */}

      <div className="ww-goals-body">
        {items.length > 0 && (
          <button
            type="button"
            className="ww-goals-edit-shortcut"
            onClick={() => openEdit(selected)}
            aria-label={`Edit ${selected?.name ?? "goal"}`}
            title="Edit saved goal amount"
          >
            <EditIcon />
          </button>
        )}

        {items.length === 0 ? (
          <p className="ww-goals-empty">No goals have been created yet.</p>
        ) : (
          <div className="ww-goals-list">
            {items.map((goal) => (
              <button
                type="button"
                key={goal.key}
                className="ww-goals-row"
                onClick={() => openDetail(goal)}
                title={`View ${goal.name} goal`}
              >
                <span className="ww-goals-icon">
                  <GoalIcon name={goal.name} />
                </span>

                <span className="ww-goals-name">{goal.name}</span>

                <span
                  className="ww-goals-progress"
                  role="progressbar"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={
                    goal.progress === null
                      ? undefined
                      : Math.min(100, Math.max(0, goal.progress))
                  }
                  aria-valuetext={
                    goal.progress === null
                      ? "Progress unavailable"
                      : `${goal.progress.toFixed(1)} percent`
                  }
                  aria-label={`${goal.name} progress`}
                >
                  <span
                    style={{
                      width: `${Math.min(
                        100,
                        Math.max(0, goal.progress ?? 0),
                      )}%`,
                    }}
                  />

                  <i
                    style={{
                      left: `${Math.min(
                        100,
                        Math.max(0, goal.progress ?? 0),
                      )}%`,
                    }}
                  />
                </span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* DETAILS / EDIT DRAWER */}

      {drawer &&
        createPortal(
          <div
            className="ww-finance-overlay"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget && !saving) {
                setDrawer(null);
              }
            }}
          >
            <aside
              className="ww-finance-drawer"
              role="dialog"
              aria-modal="true"
              aria-labelledby="ww-goals-drawer-title"
            >
              <div className="ww-finance-drawer-head">
                <div>
                  <small>WALLET WISE AI</small>

                  <h2 id="ww-goals-drawer-title">
                    {drawer === "overview"
                      ? "Your goals"
                      : drawer === "edit"
                        ? "Edit goal"
                        : "Goal details"}
                  </h2>
                </div>

                <button
                  type="button"
                  onClick={() => setDrawer(null)}
                  disabled={saving}
                  aria-label="Close goals"
                >
                  ×
                </button>
              </div>

              <div className="ww-finance-drawer-body">
                {/* OVERVIEW */}

                {drawer === "overview" && (
                  <>
                    <p className="ww-finance-muted">
                      Select a goal to view its progress or update the amount
                      saved.
                    </p>

                    <div className="ww-goals-overview">
                      {items.length === 0 && (
                        <p>No goals have been created yet.</p>
                      )}

                      {items.map((goal) => (
                        <button
                          type="button"
                          key={goal.key}
                          onClick={() => openDetail(goal)}
                        >
                          <span>{goal.name}</span>

                          <strong>
                            {goal.progress === null
                              ? "—"
                              : `${goal.progress.toFixed(1)}%`}
                          </strong>
                        </button>
                      ))}
                    </div>
                  </>
                )}

                {/* SELECTED GOAL */}

                {selected && drawer === "detail" && (
                  <>
                    <div className="ww-goals-detail-title">
                      <GoalIcon name={selected.name} />

                      <h3>{selected.name}</h3>
                    </div>

                    <div className="ww-finance-stats">
                      <div>
                        <span>Saved</span>
                        <strong>{money(selected.saved)}</strong>
                      </div>

                      <div>
                        <span>Target</span>
                        <strong>{money(selected.target)}</strong>
                      </div>

                      <div>
                        <span>Progress</span>
                        <strong>
                          {selected.progress === null
                            ? "—"
                            : `${selected.progress.toFixed(1)}%`}
                        </strong>
                      </div>

                      {selected.targetDate && (
                        <div>
                          <span>Target date</span>
                          <strong>
                            {new Date(selected.targetDate).toLocaleDateString(
                              "en-ZA",
                            )}
                          </strong>
                        </div>
                      )}

                      {selected.requiredMonthlyContribution != null && (
                        <div>
                          <span>Monthly amount needed</span>

                          <strong>
                            {money(
                              asNumber(selected.requiredMonthlyContribution),
                            )}
                          </strong>
                        </div>
                      )}

                      {selected.description && (
                        <p className="ww-finance-muted">
                          {selected.description}
                        </p>
                      )}

                      {success && (
                        <p className="ww-finance-success" role="status">
                          {success}
                        </p>
                      )}

                      {selected.id && (
                        <button
                          type="button"
                          className="ww-finance-primary"
                          onClick={() => openEdit(selected)}
                        >
                          Edit saved amount
                        </button>
                      )}

                      <button
                        type="button"
                        className="ww-finance-secondary"
                        onClick={() => setDrawer("overview")}
                      >
                        All goals
                      </button>
                    </div>
                  </>
                )}

                {/* EDIT GOAL */}

                {selected && drawer === "edit" && (
                  <form className="ww-goals-form" onSubmit={save}>
                    <h3>{selected.name}</h3>

                    <p className="ww-finance-muted">
                      Update the amount already saved towards this goal. This
                      changes your stored goal progress.
                    </p>

                    <label htmlFor="ww-goal-saved">Amount saved (R)</label>

                    <input
                      id="ww-goal-saved"
                      type="number"
                      min="0"
                      max={selected.target ?? undefined}
                      step="0.01"
                      value={savedInput}
                      onChange={(event) => setSavedInput(event.target.value)}
                      required
                    />

                    <p className="ww-finance-muted">
                      Target: {money(selected.target)}
                    </p>

                    {error && (
                      <p className="ww-finance-error" role="alert">
                        {error}
                      </p>
                    )}

                    <button
                      type="submit"
                      className="ww-finance-primary"
                      disabled={saving}
                    >
                      {saving ? "Saving..." : "Save goal progress"}
                    </button>

                    <button
                      type="button"
                      className="ww-finance-secondary"
                      disabled={saving}
                      onClick={() => setDrawer("detail")}
                    >
                      Cancel
                    </button>
                  </form>
                )}
              </div>
            </aside>
          </div>,
          document.body,
        )}
    </section>
  );
}
