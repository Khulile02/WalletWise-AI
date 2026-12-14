import { z } from "zod";

// MONEY
//
// Allows zero.

const moneySchema = z
  .union([z.string(), z.number()])
  .transform((value) => String(value))
  .refine((value) => /^\d+(\.\d{1,2})?$/.test(value), {
    message:
      "Amount must be a valid non-negative monetary value with up to 2 decimal places.",
  });

// CATEGORY CHANGE

const categoryBudgetChangeSchema = z.object({
  categoryId: z.string().uuid(),

  plannedAmount: moneySchema,
});

// GOAL CHANGE

const goalChangeSchema = z.object({
  goalId: z.string().uuid(),

  isActive: z.boolean().optional(),

  monthlyContribution: moneySchema.optional(),
});

// DEBT CHANGE

const debtChangeSchema = z.object({
  debtId: z.string().uuid(),

  isActive: z.boolean().optional(),

  plannedMonthlyPayment: moneySchema.optional(),
});

// BILL CHANGE

const billChangeSchema = z.object({
  billId: z.string().uuid(),

  isActive: z.boolean().optional(),

  expectedAmount: moneySchema.optional(),
});

// MONTHLY SCENARIO

export const monthlyScenarioSchema = z
  .object({
    year: z.coerce.number().int().min(2000).max(2100),

    month: z.coerce.number().int().min(1).max(12),

    name: z.string().trim().min(1).max(120).optional(),

    changes: z.object({
      expectedIncome: moneySchema.optional(),

      categoryBudgets: z
        .array(categoryBudgetChangeSchema)
        .optional()
        .default([]),

      goals: z.array(goalChangeSchema).optional().default([]),

      debts: z.array(debtChangeSchema).optional().default([]),

      bills: z.array(billChangeSchema).optional().default([]),
    }),
  })
  .superRefine((data, context) => {
    const changes = data.changes;

    const hasChange =
      changes.expectedIncome !== undefined ||
      changes.categoryBudgets.length > 0 ||
      changes.goals.length > 0 ||
      changes.debts.length > 0 ||
      changes.bills.length > 0;

    if (!hasChange) {
      context.addIssue({
        code: "custom",

        path: ["changes"],

        message: "At least one scenario change is required.",
      });
    }
  });
