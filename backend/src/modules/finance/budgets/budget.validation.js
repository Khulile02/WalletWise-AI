import { z } from "zod";

// MONEY

const moneySchema = z
  .string()
  .trim()
  .regex(
    /^\d+(\.\d{1,2})?$/,
    "Amount must be a valid monetary value with up to 2 decimal places.",
  );

const positiveMoneySchema = moneySchema.refine((value) => Number(value) > 0, {
  message: "Amount must be greater than 0.",
});

// CATEGORY ALLOCATION

const budgetAllocationSchema = z.object({
  categoryId: z.string().trim().uuid("Category ID must be a valid UUID."),
  plannedAmount: positiveMoneySchema,
});

const cents = (value) => {
  const [whole, decimal = ""] = value.split(".");
  return BigInt(whole) * 100n + BigInt(decimal.padEnd(2, "0") || "0");
};

const validateUniqueCategories = (allocations, context) => {
  const ids = allocations.map((allocation) => allocation.categoryId);
  if (new Set(ids).size !== ids.length) {
    context.addIssue({
      code: "custom",
      path: ["allocations"],
      message: "The same category cannot appear more than once in a budget.",
    });
  }
};

// This is an early request-level check. The service repeats it
// with the effective stored values, including partial updates.
const validateAllocationTotal = (limit, allocations, context) => {
  if (limit === undefined || allocations === undefined) return;
  const total = allocations.reduce(
    (sum, allocation) => sum + cents(allocation.plannedAmount),
    0n,
  );
  if (total > cents(limit)) {
    context.addIssue({
      code: "custom",
      path: ["allocations"],
      message:
        "Total category allocations cannot exceed the overall monthly budget.",
    });
  }
};

// CREATE BUDGET VERSION

export const createBudgetSchema = z
  .object({
    year: z.coerce.number().int().min(2000).max(2100),
    month: z.coerce.number().int().min(1).max(12),
    expectedIncome: moneySchema,
    monthlyLimit: positiveMoneySchema,
    allocations: z
      .array(budgetAllocationSchema)
      .min(1, "At least one category allocation is required."),
  })
  .superRefine((data, context) => {
    validateUniqueCategories(data.allocations, context);
    validateAllocationTotal(data.monthlyLimit, data.allocations, context);
  });

// UPDATE EXISTING VERSION

export const updateBudgetSchema = z
  .object({
    expectedIncome: moneySchema.optional(),
    monthlyLimit: positiveMoneySchema.optional(),
    allocations: z
      .array(budgetAllocationSchema)
      .min(1, "At least one category allocation is required.")
      .optional(),
  })
  .superRefine((data, context) => {
    if (data.allocations) {
      validateUniqueCategories(data.allocations, context);
    }
    validateAllocationTotal(data.monthlyLimit, data.allocations, context);
    if (Object.keys(data).length === 0) {
      context.addIssue({
        code: "custom",
        message: "At least one field must be provided.",
      });
    }
  });

// ROUTE PARAMS / QUERY

export const budgetIdSchema = z.object({
  budgetId: z.string().trim().uuid("Budget ID must be a valid UUID."),
});

export const budgetPeriodSchema = z.object({
  year: z.coerce.number().int().min(2000).max(2100),
  month: z.coerce.number().int().min(1).max(12),
});
