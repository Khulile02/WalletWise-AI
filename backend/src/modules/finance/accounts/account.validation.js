import { z } from "zod";

// CHECKING THE ACCOUNT TYPE
const accountTypeSchema = z.enum([
  "CURRENT",
  "SAVINGS",
  "CREDIT_CARD",
  "LOAN",
  "CASH",
  "INVESTMENT",
  "OTHER",
]);

// CHECKING THE BALANCE BASIS
const balanceBasisSchema = z.enum(["LEDGER", "AVAILABLE", "USER_ENTERED"]);

// CHECKING THE MONEY VALUE
const moneyStringSchema = z
  .string()
  .trim()
  .regex(
    /^-?\d+(\.\d{1,2})?$/,
    "Amount must be a valid monetary value with up to 2 decimal places.",
  );

// CREATE ACCOUNT VALIDATION
export const createAccountSchema = z.object({
  // ACCOUNT NAME
  name: z.string().trim().min(1, "Account name is required.").max(100),

  // FINANCIAL INSTITUTION
  institution: z.string().trim().max(100).optional().nullable(),

  // ACCOUNT TYPE
  accountType: accountTypeSchema,

  // ACCOUNT CURRENCY - DEFAULTS TO ZAR
  currency: z
    .string()
    .trim()
    .length(3)
    .transform((value) => value.toUpperCase())
    .default("ZAR"),

  // OPENING BALANCE
  openingBalance: moneyStringSchema,

  // BALANCE DATE
  balanceAsOf: z.coerce.date(),

  // BALANCE BASIS - DEFAULTS TO USER_ENTERED
  balanceBasis: balanceBasisSchema.default("USER_ENTERED"),
});

// UPDATE ACCOUNT VALIDATION
export const updateAccountSchema = z
  .object({
    // UPDATE ACCOUNT NAME
    name: z.string().trim().min(1).max(100).optional(),

    // UPDATE FINANCIAL INSTITUTION
    institution: z.string().trim().max(100).nullable().optional(),

    // UPDATE ACCOUNT TYPE
    accountType: accountTypeSchema.optional(),

    // UPDATE CURRENCY
    currency: z
      .string()
      .trim()
      .length(3)
      .transform((value) => value.toUpperCase())
      .optional(),

    // ACCOUNT STATUS
    isActive: z.boolean().optional(),
  })

  // CHECK THAT AT LEAST ONE FIELD WAS PROVIDED
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field must be provided.",
  });
