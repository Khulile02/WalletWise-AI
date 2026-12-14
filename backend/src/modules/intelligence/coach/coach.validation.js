import { z } from "zod";

// MONEY

const moneySchema = z
  .union([z.string(), z.number()])
  .transform((value) => String(value))
  .refine((value) => /^\d+(\.\d{1,2})?$/.test(value), {
    message: "Amount must be a valid non-negative monetary value.",
  });

// CHAT HISTORY

const historyMessageSchema = z.object({
  role: z.enum(["user", "assistant"]),

  content: z.string().trim().min(1).max(4000),
});

// CATEGORY SCENARIO

const categoryChangeSchema = z.object({
  categoryId: z.string().uuid(),

  plannedAmount: moneySchema,
});

// GOAL SCENARIO

const goalChangeSchema = z.object({
  goalId: z.string().uuid(),

  isActive: z.boolean().optional(),

  monthlyContribution: moneySchema.optional(),
});

// DEBT SCENARIO

const debtChangeSchema = z.object({
  debtId: z.string().uuid(),

  isActive: z.boolean().optional(),

  plannedMonthlyPayment: moneySchema.optional(),
});

// BILL SCENARIO

const billChangeSchema = z.object({
  billId: z.string().uuid(),

  isActive: z.boolean().optional(),

  expectedAmount: moneySchema.optional(),
});

// OPTIONAL SCENARIO

const scenarioSchema = z.object({
  name: z.string().trim().max(120).optional(),

  changes: z.object({
    expectedIncome: moneySchema.optional(),

    categoryBudgets: z.array(categoryChangeSchema).optional().default([]),

    goals: z.array(goalChangeSchema).optional().default([]),

    debts: z.array(debtChangeSchema).optional().default([]),

    bills: z.array(billChangeSchema).optional().default([]),
  }),
});

// COACH MESSAGE

export const coachMessageSchema = z.object({
  message: z.string().trim().min(1, "Message is required.").max(4000),

  year: z.coerce.number().int().min(2000).max(2100),

  month: z.coerce.number().int().min(1).max(12),

  history: z.array(historyMessageSchema).max(8).optional().default([]),

  scenario: scenarioSchema.optional(),
});
