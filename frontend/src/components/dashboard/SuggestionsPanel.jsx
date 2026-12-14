import { useEffect, useRef } from "react";

// ACTIONS THAT MUTATE FINANCIAL DOMAINS

const APPLY_ACTIONS = new Set([
  "CREATE_BILL",
  "UPDATE_BILL",
  "SET_CATEGORY_BUDGET",
  "UPDATE_GOAL_CONTRIBUTION",
  "UPDATE_DEBT_PAYMENT",
]);

// PANEL

const SuggestionsPanel = ({
  suggestions = [],
  loading = false,
  actionId = null,
  onApply,
  onDismiss,
  onRefresh,
  onCoach,
  onViewed,
}) => {
  const viewed = useRef(new Set());

  const visible = Array.isArray(suggestions) ? suggestions.slice(0, 5) : [];

  // ====================================================
  // VIEWED ACTIVITY
  // ====================================================

  useEffect(() => {
    for (const suggestion of visible) {
      if (!suggestion?.id) {
        continue;
      }

      if (viewed.current.has(suggestion.id)) {
        continue;
      }

      viewed.current.add(suggestion.id);

      onViewed?.(suggestion.id);
    }
  }, [visible, onViewed]);

  // ====================================================
  // EMPTY
  // ====================================================

  if (!loading && visible.length === 0) {
    return (
      <div>
        <p style={{ opacity: 0.7 }}>No pending recommendations right now.</p>

        <button type="button" onClick={onRefresh} disabled={loading}>
          Check again
        </button>
      </div>
    );
  }

  return (
    <div
      style={{
        display: "grid",
        gap: 10,
      }}
    >
      <div
        style={{
          display: "flex",
          justifyContent: "flex-end",
        }}
      >
        <button type="button" onClick={onRefresh} disabled={loading}>
          {loading ? "Refreshing..." : "Refresh"}
        </button>
      </div>

      {visible.map((suggestion) => {
        const busy = actionId === suggestion.id;

        const canApply = APPLY_ACTIONS.has(suggestion.actionType);

        const canCoach = suggestion.actionType === "OPEN_COACH";

        return (
          <article
            key={suggestion.id}
            style={{
              border: "1px solid rgba(148,163,184,.2)",
              borderRadius: 10,
              padding: 12,
            }}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                gap: 12,
              }}
            >
              <strong>{suggestion.title}</strong>

              {suggestion.evidence?.severity && (
                <small>{suggestion.evidence.severity}</small>
              )}
            </div>

            <p
              style={{
                margin: "7px 0 10px",
                opacity: 0.8,
                lineHeight: 1.4,
              }}
            >
              {suggestion.message}
            </p>

            <div
              style={{
                display: "flex",
                gap: 8,
                flexWrap: "wrap",
              }}
            >
              {canApply && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onApply?.(suggestion)}
                >
                  {busy ? "Applying..." : suggestion.actionLabel || "Apply"}
                </button>
              )}

              {canCoach && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    onCoach?.(
                      suggestion.actionPayload?.prompt ?? suggestion.message,
                    )
                  }
                >
                  {suggestion.actionLabel || "Ask Coach"}
                </button>
              )}

              {!canApply && !canCoach && suggestion.actionLabel && (
                <span
                  style={{
                    fontSize: 12,
                    opacity: 0.65,
                    padding: "6px 0",
                  }}
                >
                  {suggestion.actionLabel}
                </span>
              )}

              <button
                type="button"
                disabled={busy}
                onClick={() => onDismiss?.(suggestion)}
              >
                Dismiss
              </button>
            </div>
          </article>
        );
      })}
    </div>
  );
};

export default SuggestionsPanel;
