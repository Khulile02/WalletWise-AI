import {
  createBrowserRouter,
  Navigate,
  Link,
  useParams,
  useSearchParams,
} from "react-router-dom";

import DashboardPage from "../features/dashboard/DashboardPage.jsx";

import RefundReviewCard from "../features/imports/RefundReviewCard.jsx";

// ======================================================
// WALLETWISE ROUTER
// ======================================================

const TEST_IMPORT_ID = "2eb3f0f4-5767-410c-a175-fdffe14b6068";

// ======================================================
// TEST TRANSACTIONS REQUIRING USER CONFIRMATION
// ======================================================

const REVIEW_TRANSACTIONS = [
  {
    rowNumber: 43,
    title: "Takealot Refund",
    amount: "R605.71",
    date: "14 January 2026",
  },
  {
    rowNumber: 680,
    title: "Takealot Refund",
    amount: "R882.47",
    date: "11 August 2026",
  },
];

// ======================================================
// IMPORT REVIEW PAGE
// ======================================================

function ImportReviewPage() {
  const { importId } = useParams();

  const [searchParams] = useSearchParams();

  const requestedRow = Number(searchParams.get("row") ?? 43);

  const selectedRow = REVIEW_TRANSACTIONS.some(
    (transaction) => transaction.rowNumber === requestedRow,
  )
    ? requestedRow
    : 43;

  const activeImportId = importId || TEST_IMPORT_ID;

  return (
    <main
      style={{
        minHeight: "100vh",
        background: "#090e1b",
        color: "#f8fafc",
        padding: "32px 24px",
        boxSizing: "border-box",
      }}
    >
      <div
        style={{
          maxWidth: "1050px",
          margin: "0 auto",
        }}
      >
        {/* =========================================== */}
        {/* HEADER */}
        {/* =========================================== */}

        <Link
          to="/dashboard"
          style={{
            color: "#60a5fa",
            textDecoration: "none",
            fontSize: "14px",
          }}
        >
          ← Back to Dashboard
        </Link>

        <div
          style={{
            marginTop: "28px",
            marginBottom: "28px",
          }}
        >
          <h1
            style={{
              fontSize: "30px",
              fontWeight: 700,
              margin: "0 0 10px",
            }}
          >
            Transaction Review
          </h1>

          <p
            style={{
              color: "#94a3b8",
              margin: 0,
              lineHeight: 1.6,
            }}
          >
            Review transactions that need your confirmation before completing
            the bank statement import.
          </p>
        </div>

        {/* =========================================== */}
        {/* TRANSACTION SELECTOR */}
        {/* =========================================== */}

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))",
            gap: "14px",
            marginBottom: "28px",
          }}
        >
          {REVIEW_TRANSACTIONS.map((transaction) => {
            const isSelected = selectedRow === transaction.rowNumber;

            return (
              <Link
                key={transaction.rowNumber}
                to={`/imports/${encodeURIComponent(
                  activeImportId,
                )}/review?row=${transaction.rowNumber}`}
                style={{
                  textDecoration: "none",
                  color: "#f8fafc",
                  background: isSelected ? "#172554" : "#111827",
                  border: isSelected
                    ? "1px solid #3b82f6"
                    : "1px solid #374151",
                  borderRadius: "14px",
                  padding: "18px",
                  display: "block",
                }}
              >
                <div
                  style={{
                    color: "#94a3b8",
                    fontSize: "12px",
                    marginBottom: "8px",
                  }}
                >
                  Transaction row {transaction.rowNumber}
                </div>

                <div
                  style={{
                    fontWeight: 600,
                    marginBottom: "8px",
                  }}
                >
                  {transaction.title}
                </div>

                <div
                  style={{
                    fontSize: "22px",
                    fontWeight: 700,
                    color: "#5eead4",
                  }}
                >
                  +{transaction.amount}
                </div>

                <div
                  style={{
                    marginTop: "8px",
                    fontSize: "12px",
                    color: "#94a3b8",
                  }}
                >
                  {transaction.date}
                </div>
              </Link>
            );
          })}
        </div>

        {/* =========================================== */}
        {/* SELECTED TRANSACTION */}
        {/* =========================================== */}

        <RefundReviewCard
          key={`${activeImportId}-${selectedRow}`}
          importId={activeImportId}
          rowNumber={selectedRow}
          onDecisionSaved={({ rowNumber, action, result }) => {
            console.info("WalletWise import decision saved", {
              importId: activeImportId,
              rowNumber,
              action,
              status: result?.status,
              approval: result?.approval?.summary,
            });
          }}
        />

        {/* =========================================== */}
        {/* INFORMATION */}
        {/* =========================================== */}

        <p
          style={{
            maxWidth: "720px",
            color: "#94a3b8",
            fontSize: "13px",
            marginTop: "24px",
            lineHeight: 1.6,
          }}
        >
          Decisions are saved through the WalletWise import API. Saving a
          decision does not commit the statement.
        </p>
      </div>
    </main>
  );
}

// ======================================================
// ROUTES
// ======================================================

const router = createBrowserRouter([
  {
    path: "/",
    element: <Navigate to="/dashboard" replace />,
  },

  // ====================================================
  // DASHBOARD
  // ====================================================

  {
    path: "/dashboard",
    element: <DashboardPage />,
  },

  // ====================================================
  // IMPORT REVIEW SHORTCUT
  // ====================================================

  {
    path: "/imports/review",
    element: (
      <Navigate to={`/imports/${TEST_IMPORT_ID}/review?row=43`} replace />
    ),
  },

  // ====================================================
  // IMPORT REVIEW
  // ====================================================

  {
    path: "/imports/:importId/review",
    element: <ImportReviewPage />,
  },
]);

export default router;
