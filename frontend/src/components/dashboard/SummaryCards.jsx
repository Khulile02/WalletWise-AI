// FORMAT ZAR

const formatCurrency = (value) => {
  return new Intl.NumberFormat("en-ZA", {
    style: "currency",
    currency: "ZAR",

    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number(value ?? 0));
};

// FORMAT BALANCE DATE

const formatBalanceDate = (value) => {
  if (!value) {
    return null;
  }

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return null;
  }

  return date.toLocaleString("en-ZA", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
};

// SUMMARY CARDS

const SummaryCards = ({ summary, remaining }) => {
  // ====================================================
  // REMAINING VALUE
  // ====================================================

  const hasRemaining = remaining?.hasBalanceData === true;

  const remainingValue = hasRemaining ? formatCurrency(remaining.amount) : "—";

  // ====================================================
  // REMAINING DESCRIPTION
  // ====================================================

  let remainingDescription = "No balance data yet";

  if (hasRemaining && remaining?.isComplete) {
    remainingDescription = "Available now";
  }

  if (hasRemaining && !remaining?.isComplete) {
    remainingDescription = "Some account balances are missing";
  }

  // ====================================================
  // BALANCE AS-OF
  // ====================================================

  const balanceDate = formatBalanceDate(remaining?.asOf);

  // ====================================================
  // CARDS
  // ====================================================

  const cards = [
    {
      key: "income",

      label: "Income",

      value: formatCurrency(summary?.totalIncome),

      description: "Income this month",

      type: "positive",
    },

    {
      key: "spending",

      label: "Spending",

      value: formatCurrency(summary?.totalSpending),

      description: "Spent this month",

      type: "negative",
    },

    {
      key: "remaining",

      label: "Remaining",

      value: remainingValue,

      description: remainingDescription,

      subDescription: balanceDate ? `Updated ${balanceDate}` : null,

      type: "remaining",
    },

    {
      key: "cash-flow",

      label: "Net Cash Flow",

      value: formatCurrency(summary?.netCashFlow),

      description: "Income minus spending",

      type: Number(summary?.netCashFlow ?? 0) >= 0 ? "positive" : "negative",
    },
  ];

  // ====================================================
  // PAGE
  // ====================================================

  return (
    <div className="summary-cards">
      {cards.map((card) => (
        <div
          className={`summary-card summary-card-${card.type}`}
          key={card.key}
        >
          <div className="summary-card-header">
            <span className="summary-card-label">{card.label}</span>
          </div>

          <strong className="summary-card-value">{card.value}</strong>

          <span className="summary-card-description">{card.description}</span>

          {card.subDescription && (
            <span className="summary-card-subdescription">
              {card.subDescription}
            </span>
          )}
        </div>
      ))}
    </div>
  );
};

export default SummaryCards;
