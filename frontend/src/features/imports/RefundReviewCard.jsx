import { useEffect, useState } from "react";
import apiClient from "../../api/apiClient.js";

// ======================================================
// WALLETWISE - REFUND REVIEW CARD
//
// Backend routes:
// GET  /imports/:importId
// POST /imports/:importId/decisions
//
// Saving a decision does NOT commit the import.
// ======================================================

const DEFAULT_IMPORT_ID = "2eb3f0f4-5767-410c-a175-fdffe14b6068";

const DEFAULT_ROW_NUMBER = 43;

const ACTIONS = [
  {
    value: "CONFIRM_REFUND",
    label: "Confirm Refund",
    description: "Treat this incoming payment as a refund.",
    color: "#0d9488",
  },
  {
    value: "IMPORT",
    label: "Import Normally",
    description: "Treat this payment as ordinary income.",
    color: "#2563eb",
  },
  {
    value: "IGNORE",
    label: "Ignore",
    description: "Exclude this transaction from the import.",
    color: "#475569",
  },
];

const styles = {
  card: {
    width: "100%",
    maxWidth: "720px",
    boxSizing: "border-box",
    background: "#111827",
    color: "#f9fafb",
    border: "1px solid #374151",
    borderRadius: "16px",
    padding: "24px",
    fontFamily: "inherit",
  },

  header: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "flex-start",
    gap: "12px",
    flexWrap: "wrap",
  },

  badge: {
    fontSize: "12px",
    fontWeight: 600,
    borderRadius: "999px",
    padding: "7px 12px",
    background: "#78350f",
    color: "#fef3c7",
  },

  transaction: {
    background: "#1f2937",
    borderRadius: "12px",
    padding: "20px",
    marginTop: "20px",
  },

  amount: {
    fontSize: "30px",
    fontWeight: 700,
    color: "#5eead4",
  },

  muted: {
    color: "#94a3b8",
    fontSize: "13px",
  },

  buttons: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))",
    gap: "12px",
    marginTop: "24px",
  },

  button: {
    border: "none",
    borderRadius: "10px",
    color: "#ffffff",
    padding: "13px 16px",
    fontWeight: 600,
    fontSize: "14px",
    cursor: "pointer",
  },

  result: {
    marginTop: "18px",
    borderTop: "1px solid #374151",
    paddingTop: "16px",
  },
};

// ======================================================
// HELPERS
// ======================================================

const formatMoney = (amount) => {
  return new Intl.NumberFormat("en-ZA", {
    style: "currency",
    currency: "ZAR",
  }).format(Number(amount ?? 0));
};

const formatDate = (value) => {
  if (!value) return "Unknown date";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "Unknown date";
  }

  return new Intl.DateTimeFormat("en-ZA", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
};

const unwrap = (response) => {
  return response?.data?.data ?? response?.data ?? {};
};

const extractBatch = (response) => {
  const data = unwrap(response);

  if (Array.isArray(data?.batch?.rows)) {
    return data.batch;
  }

  if (Array.isArray(data?.rows)) {
    return data;
  }

  throw new Error("The API did not return a valid import batch.");
};

const getErrorMessage = (error) => {
  return (
    error?.response?.data?.message ??
    error?.message ??
    "Unable to process the request."
  );
};

// ======================================================
// COMPONENT
// ======================================================

export default function RefundReviewCard({
  importId = DEFAULT_IMPORT_ID,
  rowNumber = DEFAULT_ROW_NUMBER,
  onDecisionSaved,
}) {
  const [batch, setBatch] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const [approvalSummary, setApprovalSummary] = useState(null);

  const [reloadKey, setReloadKey] = useState(0);

  // ====================================================
  // LOAD IMPORT FROM BACKEND
  // ====================================================

  useEffect(() => {
    let active = true;

    const load = async () => {
      setLoading(true);
      setError("");

      try {
        const response = await apiClient.get(
          `/imports/${encodeURIComponent(importId)}`,
        );

        const importedBatch = extractBatch(response);

        if (active) {
          setBatch(importedBatch);
        }
      } catch (loadError) {
        if (active) {
          setError(getErrorMessage(loadError));
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    };

    load();

    return () => {
      active = false;
    };
  }, [importId, reloadKey]);

  // ====================================================
  // GET ROW
  // ====================================================

  const row =
    batch?.rows?.find((item) => Number(item.rowNumber) === Number(rowNumber)) ??
    null;

  const flags = Array.isArray(row?.reviewData?.flags)
    ? row.reviewData.flags
    : [];

  const isRefundCandidate =
    row?.direction === "INFLOW" && flags.includes("POSSIBLE_REFUND");

  const isPending = row?.decision === "PENDING";

  const isCommitted = batch?.status === "COMMITTED";

  const canSubmit =
    Boolean(row) && isRefundCandidate && isPending && !isCommitted && !saving;

  // ====================================================
  // SAVE USER DECISION
  // ====================================================

  const handleDecision = async (action) => {
    if (!canSubmit) return;

    const selected = ACTIONS.find((item) => item.value === action);

    if (!selected) return;

    if (action === "IMPORT") {
      const confirmed = window.confirm(
        "Import this payment as ordinary income? " +
          "Choose this only if the payment is not a refund.",
      );

      if (!confirmed) return;
    }

    if (action === "IGNORE") {
      const confirmed = window.confirm(
        "Ignore this transaction? It will be excluded " + "from the import.",
      );

      if (!confirmed) return;
    }

    setSaving(true);
    setError("");
    setSuccess("");

    try {
      // Backend route verified in import.routes.js.

      const response = await apiClient.post(
        `/imports/${encodeURIComponent(importId)}/decisions`,
        {
          decisions: [
            {
              rowNumber: Number(rowNumber),
              action,
            },
          ],
        },
      );

      const result = unwrap(response);

      setApprovalSummary(result?.approval?.summary ?? null);

      // Reflect the confirmed API write locally.

      setBatch((current) => {
        if (!current) return current;

        return {
          ...current,
          status: result?.status ?? current.status,
          rows: current.rows.map((item) =>
            Number(item.rowNumber) === Number(rowNumber)
              ? {
                  ...item,
                  decision: action,
                }
              : item,
          ),
        };
      });

      setSuccess(`${selected.label} saved successfully.`);

      // Refresh the saved batch from the database.

      try {
        const refreshed = await apiClient.get(
          `/imports/${encodeURIComponent(importId)}`,
        );

        setBatch(extractBatch(refreshed));
      } catch {
        setSuccess(
          `${selected.label} saved. Reload the page ` +
            "to retrieve the latest import status.",
        );
      }

      if (typeof onDecisionSaved === "function") {
        try {
          onDecisionSaved({
            importId,
            rowNumber: Number(rowNumber),
            action,
            result,
          });
        } catch (callbackError) {
          console.error("Refund review callback failed:", callbackError);
        }
      }
    } catch (saveError) {
      setError(getErrorMessage(saveError));
    } finally {
      setSaving(false);
    }
  };

  // ====================================================
  // LOADING
  // ====================================================

  if (loading && !batch) {
    return (
      <section style={styles.card}>
        <p role="status">Loading refund review...</p>
      </section>
    );
  }

  // ====================================================
  // ERROR OR MISSING ROW
  // ====================================================

  if (!batch) {
    return (
      <section style={styles.card}>
        <h2>Refund review</h2>

        <p role="alert" style={{ color: "#fca5a5" }}>
          {error || "Unable to load the import."}
        </p>

        <button
          type="button"
          style={{
            ...styles.button,
            background: "#475569",
          }}
          onClick={() => setReloadKey((key) => key + 1)}
        >
          Try Again
        </button>
      </section>
    );
  }

  if (!row) {
    return (
      <section style={styles.card}>
        <h2>Refund review</h2>

        <p>Transaction row {rowNumber} was not found.</p>
      </section>
    );
  }

  // ====================================================
  // MAIN UI
  // ====================================================

  return (
    <section style={styles.card}>
      <div style={styles.header}>
        <div>
          <p style={styles.muted}>Statement Review / Row {rowNumber}</p>

          <h2
            style={{
              fontSize: "22px",
              margin: "4px 0",
            }}
          >
            Possible Refund
          </h2>
        </div>

        <span
          style={{
            ...styles.badge,
            ...(isPending
              ? {}
              : {
                  background: "#134e4a",
                  color: "#ccfbf1",
                }),
          }}
        >
          {isPending ? "Needs Confirmation" : row.decision.replaceAll("_", " ")}
        </span>
      </div>

      <div style={styles.transaction}>
        <div style={styles.amount}>+{formatMoney(row.amount)}</div>

        <p
          style={{
            marginBottom: "6px",
            overflowWrap: "anywhere",
            fontWeight: 600,
          }}
        >
          {row.description}
        </p>

        <p style={styles.muted}>
          {formatDate(row.bookedAt)}
          {" • "}
          {row.direction}
          {" • "}
          {row.financialTreatment}
        </p>
      </div>

      <p
        style={{
          marginTop: "20px",
          lineHeight: 1.6,
          color: "#cbd5e1",
        }}
      >
        WalletWise detected an incoming transaction that appears to be a refund.
        Confirm how it should be treated before completing the statement import.
      </p>

      {!isRefundCandidate && (
        <p role="alert" style={{ color: "#fca5a5" }}>
          This transaction is not currently marked as a refund candidate.
        </p>
      )}

      {canSubmit && (
        <div style={styles.buttons}>
          {ACTIONS.map((action) => (
            <button
              key={action.value}
              type="button"
              title={action.description}
              disabled={saving}
              onClick={() => handleDecision(action.value)}
              style={{
                ...styles.button,
                background: action.color,
                opacity: saving ? 0.6 : 1,
                cursor: saving ? "wait" : "pointer",
              }}
            >
              {saving ? "Saving..." : action.label}
            </button>
          ))}
        </div>
      )}

      {!isPending && (
        <p
          role="status"
          style={{
            color: "#5eead4",
            marginTop: "20px",
            fontWeight: 600,
          }}
        >
          Decision recorded: {row.decision.replaceAll("_", " ")}
        </p>
      )}

      {isCommitted && (
        <p style={styles.muted}>This import has already been committed.</p>
      )}

      {error && (
        <p
          role="alert"
          style={{
            color: "#fca5a5",
            marginTop: "16px",
          }}
        >
          {error}
        </p>
      )}

      {success && (
        <p
          role="status"
          style={{
            color: "#5eead4",
            marginTop: "16px",
          }}
        >
          {success}
        </p>
      )}

      {approvalSummary && (
        <div style={styles.result}>
          <h3>Approval Status</h3>

          <p>
            Import-ready transactions:{" "}
            <strong>{approvalSummary.importReadyCount}</strong>
          </p>

          <p>
            Confirmed refunds:{" "}
            <strong>{approvalSummary.confirmedRefundCount}</strong>
          </p>

          <p>
            Unresolved transactions:{" "}
            <strong>{approvalSummary.unresolvedCount}</strong>
          </p>
        </div>
      )}

      <p
        style={{
          ...styles.muted,
          marginTop: "22px",
        }}
      >
        Saving your decision does not commit the import or affect other pending
        rows.
      </p>
    </section>
  );
}
