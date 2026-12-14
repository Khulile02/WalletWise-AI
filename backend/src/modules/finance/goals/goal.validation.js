import { z } from "zod";

// MONEY
const moneySchema = z
  .string()
  .trim()
  .regex(
    /^\d+(\.\d{1,2})?$/,
    "Amount must be a valid monetary value with up to 2 decimal places.",
  )
  .refine((value) => Number(value) >= 0, {
    message: "Amount cannot be negative.",
  });

// POSITIVE MONEY
const positiveMoneySchema = z
  .string()
  .trim()
  .regex(
    /^\d+(\.\d{1,2})?$/,
    "Amount must be a valid monetary value with up to 2 decimal places.",
  )
  .refine((value) => Number(value) > 0, {
    message: "Amount must be greater than 0.",
  });

// PRIORITY
const prioritySchema = z.enum(["LOW", "MEDIUM", "HIGH"]);

// CREATE GOAL
export const createGoalSchema = z
  .object({
    name: z.string().trim().min(1, "Goal name is required.").max(100),

    description: z.string().trim().max(255).optional().nullable(),

    targetAmount: positiveMoneySchema,

    currentAmount: moneySchema.optional().default("0.00"),

    targetDate: z.coerce.date(),

    priority: prioritySchema.optional().default("MEDIUM"),

    isActive: z.boolean().optional().default(false),
  })
  .refine((data) => Number(data.currentAmount) <= Number(data.targetAmount), {
    message: "Current amount cannot be greater than target amount.",
    path: ["currentAmount"],
  });

// UPDATE GOAL
export const updateGoalSchema = z
  .object({
    name: z.string().trim().min(1).max(100).optional(),

    description: z.string().trim().max(255).nullable().optional(),

    targetAmount: positiveMoneySchema.optional(),

    currentAmount: moneySchema.optional(),

    targetDate: z.coerce.date().optional(),

    priority: prioritySchema.optional(),

    isActive: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field must be provided.",
  });

// GOAL ACTIVE STATUS
export const goalActiveSchema = z.object({
  isActive: z.boolean(),
});

// GOAL ID
export const goalIdSchema = z.object({
  goalId: z.string().trim().uuid("Goal ID must be a valid UUID."),
});
