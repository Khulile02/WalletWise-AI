import { z } from "zod";

// ENUMS

const debtTypes = [
  "CREDIT_CARD",
  "PERSONAL_LOAN",
  "REVOLVING_CREDIT",
  "OVERDRAFT",
  "VEHICLE_FINANCE",
  "HOME_LOAN",
  "STUDENT_LOAN",
  "STORE_ACCOUNT",
  "OTHER",
];

const debtPriorities = ["LOW", "MEDIUM", "HIGH"];

// MONEY

const moneySchema = z
  .union([z.string(), z.number()])
  .transform((value) => String(value))
  .refine((value) => /^\d+(\.\d{1,2})?$/.test(value), {
    message:
      "Amount must be a valid non-negative monetary value with up to 2 decimal places.",
  });

// POSITIVE MONEY

const positiveMoneySchema = moneySchema.refine((value) => Number(value) > 0, {
  message: "Amount must be greater than 0.",
});

// INTEREST RATE
//
// Examples:
// 28
// 28.5
// 28.0000

const interestRateSchema = z
  .union([z.string(), z.number()])
  .transform((value) => String(value))
  .refine((value) => /^\d+(\.\d{1,4})?$/.test(value), {
    message:
      "Interest rate must be a valid percentage with up to 4 decimal places.",
  })
  .refine((value) => Number(value) >= 0 && Number(value) <= 1000, {
    message: "Interest rate must be between 0 and 1000.",
  });

// CREATE DEBT

export const createDebtSchema = z
  .object({
    name: z.string().trim().min(1, "Debt name is required.").max(120),

    description: z.string().trim().max(500).optional().nullable(),

    debtType: z.enum(debtTypes),

    originalBalance: positiveMoneySchema.optional().nullable(),

    currentBalance: moneySchema,

    interestRate: interestRateSchema.optional().nullable(),

    minimumPayment: moneySchema,

    plannedMonthlyPayment: moneySchema,

    dueDay: z.coerce.number().int().min(1).max(31).optional().nullable(),

    startDate: z.coerce.date().optional().nullable(),

    targetPayoffDate: z.coerce.date().optional().nullable(),

    priority: z.enum(debtPriorities).default("MEDIUM"),

    isActive: z.boolean().default(true),
  })
  .superRefine((data, context) => {
    if (Number(data.plannedMonthlyPayment) < Number(data.minimumPayment)) {
      context.addIssue({
        code: "custom",

        path: ["plannedMonthlyPayment"],

        message:
          "Planned monthly payment cannot be lower than the minimum payment.",
      });
    }
  });

// UPDATE DEBT

export const updateDebtSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),

    description: z.string().trim().max(500).nullable().optional(),

    debtType: z.enum(debtTypes).optional(),

    originalBalance: positiveMoneySchema.nullable().optional(),

    currentBalance: moneySchema.optional(),

    interestRate: interestRateSchema.nullable().optional(),

    minimumPayment: moneySchema.optional(),

    plannedMonthlyPayment: moneySchema.optional(),

    dueDay: z.coerce.number().int().min(1).max(31).nullable().optional(),

    startDate: z.coerce.date().nullable().optional(),

    targetPayoffDate: z.coerce.date().nullable().optional(),

    priority: z.enum(debtPriorities).optional(),
  })
  .superRefine((data, context) => {
    if (Object.keys(data).length === 0) {
      context.addIssue({
        code: "custom",

        message: "At least one field must be provided.",
      });
    }

    if (
      data.minimumPayment !== undefined &&
      data.plannedMonthlyPayment !== undefined &&
      Number(data.plannedMonthlyPayment) < Number(data.minimumPayment)
    ) {
      context.addIssue({
        code: "custom",

        path: ["plannedMonthlyPayment"],

        message:
          "Planned monthly payment cannot be lower than the minimum payment.",
      });
    }
  });

// DEBT ID

export const debtIdSchema = z.object({
  debtId: z.string().trim().uuid("Debt ID must be a valid UUID."),
});

// ACTIVE STATE

export const debtActiveSchema = z.object({
  isActive: z.boolean(),
});
