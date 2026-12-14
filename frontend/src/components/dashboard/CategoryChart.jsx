import { useMemo } from "react";

import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

// HELPERS

const formatMoney = (value) => {
  const amount = Number(value);

  if (!Number.isFinite(amount)) {
    return "R0";
  }

  return new Intl.NumberFormat("en-ZA", {
    style: "currency",
    currency: "ZAR",
    maximumFractionDigits: 0,
  }).format(amount);
};

const getItems = (categories) => {
  if (Array.isArray(categories)) {
    return categories;
  }

  if (Array.isArray(categories?.categories)) {
    return categories.categories;
  }

  if (Array.isArray(categories?.items)) {
    return categories.items;
  }

  return [];
};

const getName = (item) => {
  return (
    item?.categoryName ??
    item?.category?.name ??
    item?.category ??
    item?.name ??
    "Uncategorised"
  );
};

const getAmount = (item) => {
  const value =
    item?.totalSpending ??
    item?.amount ??
    item?.spending ??
    item?.total ??
    item?.value ??
    0;

  const amount = Number(value);

  return Number.isFinite(amount) ? amount : 0;
};

// TOOLTIP

const CategoryTooltip = ({ active, payload }) => {
  if (!active || !payload?.length) {
    return null;
  }

  const item = payload[0]?.payload;

  return (
    <div
      style={{
        background: "#111827",
        border: "1px solid #374151",
        borderRadius: 8,
        padding: "10px 12px",
        color: "white",
      }}
    >
      <strong>{item?.name}</strong>

      <div style={{ marginTop: 4 }}>{formatMoney(item?.amount)}</div>
    </div>
  );
};

// CHART

const CategoryChart = ({ categories }) => {
  const data = useMemo(() => {
    return getItems(categories)
      .map((item) => ({
        name: getName(item),
        amount: getAmount(item),
      }))
      .filter((item) => item.amount > 0)
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 7);
  }, [categories]);

  if (!data.length) {
    return (
      <div
        style={{
          height: 280,
          display: "grid",
          placeItems: "center",
          opacity: 0.65,
        }}
      >
        No spending data for this period.
      </div>
    );
  }

  return (
    <div style={{ width: "100%", height: 280 }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart
          data={data}
          layout="vertical"
          margin={{
            top: 10,
            right: 20,
            bottom: 10,
            left: 10,
          }}
        >
          <CartesianGrid
            strokeDasharray="3 3"
            horizontal={false}
            opacity={0.15}
          />

          <XAxis
            type="number"
            tickFormatter={formatMoney}
            axisLine={false}
            tickLine={false}
            tick={{
              fontSize: 11,
            }}
          />

          <YAxis
            type="category"
            dataKey="name"
            width={110}
            axisLine={false}
            tickLine={false}
            tick={{
              fontSize: 11,
            }}
          />

          <Tooltip
            content={<CategoryTooltip />}
            cursor={{
              opacity: 0.08,
            }}
          />

          <Bar
            dataKey="amount"
            radius={[0, 6, 6, 0]}
            maxBarSize={28}
            fill="#0891b2"
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
};

export default CategoryChart;
