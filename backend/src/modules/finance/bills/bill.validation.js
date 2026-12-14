import { z } from "zod";

// ENUMS

const billFrequencies = ["ONCE", "MONTHLY", "QUARTERLY", "YEARLY"];

const billAmountTypes = ["FIXED", "VARIABLE"];

// MONEY

const positiveMoneySchema = z
  .union([z.string(), z.number()])
  .transform((value) => String(value))
  .refine((value) => /^\d+(\.\d{1,2})?$/.test(value), {
    message:
      "Amount must be a valid monetary value with up to 2 decimal places.",
  })
  .refine((value) => Number(value) > 0, {
    message: "Amount must be greater than 0.",
  });

// CREATE BILL

export const createBillSchema = z
  .object({
    name: z.string().trim().min(1, "Bill name is required.").max(120),

    description: z.string().trim().max(500).nullable().optional(),

    categoryId: z.string().uuid().nullable().optional(),

    merchantId: z.string().uuid().nullable().optional(),

    expectedAmount: positiveMoneySchema,

    amountType: z.enum(billAmountTypes).default("FIXED"),

    frequency: z.enum(billFrequencies).default("MONTHLY"),

    startDate: z.coerce.date(),

    endDate: z.coerce.date().nullable().optional(),

    autoPay: z.boolean().default(false),

    isActive: z.boolean().default(true),
  })
  .superRefine((data, context) => {
    if (data.endDate && data.endDate < data.startDate) {
      context.addIssue({
        code: "custom",

        path: ["endDate"],

        message: "End date cannot be before start date.",
      });
    }
  });

// UPDATE BILL

export const updateBillSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),

    description: z.string().trim().max(500).nullable().optional(),

    categoryId: z.string().uuid().nullable().optional(),

    merchantId: z.string().uuid().nullable().optional(),

    expectedAmount: positiveMoneySchema.optional(),

    amountType: z.enum(billAmountTypes).optional(),

    frequency: z.enum(billFrequencies).optional(),

    startDate: z.coerce.date().optional(),

    endDate: z.coerce.date().nullable().optional(),

    autoPay: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field must be provided.",
  });

// BILL ID

export const billIdSchema = z.object({
  billId: z.string().uuid("Bill ID must be a valid UUID."),
});

// ACTIVE STATE

export const billActiveSchema = z.object({
  isActive: z.boolean(),
});

// MONTH

export const billPeriodSchema = z.object({
  year: z.coerce.number().int().min(2000).max(2100),

  month: z.coerce.number().int().min(1).max(12),
});
