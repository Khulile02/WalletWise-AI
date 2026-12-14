import { z } from "zod";

// TRANSACTION DIRECTION
const transactionDirectionSchema = z.enum(["INFLOW", "OUTFLOW"]);

// TRANSACTION STATUS
const transactionStatusSchema = z.enum(["PENDING", "POSTED", "REVERSED"]);

// MONEY VALUE
const moneyStringSchema = z
  .string()
  .trim()
  .regex(
    /^\d+(\.\d{1,2})?$/,
    "Amount must be a valid monetary value with up to 2 decimal places.",
  )
  .refine((value) => Number(value) > 0, {
    message: "Amount must be greater than 0.",
  });

// CREATE TRANSACTION
export const createTransactionSchema = z.object({
  // ACCOUNT
  accountId: z.string().trim().uuid("Account ID must be a valid UUID."),

  // CATEGORY
  categoryId: z
    .string()
    .trim()
    .uuid("Category ID must be a valid UUID.")
    .optional()
    .nullable(),

  // MERCHANT
  merchantId: z
    .string()
    .trim()
    .uuid("Merchant ID must be a valid UUID.")
    .optional()
    .nullable(),

  // AMOUNT
  amount: moneyStringSchema,

  // DESCRIPTION
  description: z
    .string()
    .trim()
    .min(1, "Transaction description is required.")
    .max(255),

  // MERCHANT NAME
  merchantName: z.string().trim().max(150).optional().nullable(),

  // DIRECTION
  direction: transactionDirectionSchema,

  // STATUS
  status: transactionStatusSchema.default("POSTED"),

  // DATE
  bookedAt: z.coerce.date(),
});

// UPDATE TRANSACTION
export const updateTransactionSchema = z
  .object({
    // ACCOUNT
    accountId: z
      .string()
      .trim()
      .uuid("Account ID must be a valid UUID.")
      .optional(),

    // CATEGORY
    categoryId: z
      .string()
      .trim()
      .uuid("Category ID must be a valid UUID.")
      .optional()
      .nullable(),

    // MERCHANT
    merchantId: z
      .string()
      .trim()
      .uuid("Merchant ID must be a valid UUID.")
      .optional()
      .nullable(),

    // AMOUNT
    amount: moneyStringSchema.optional(),

    // DESCRIPTION
    description: z
      .string()
      .trim()
      .min(1, "Transaction description is required.")
      .max(255)
      .optional(),

    // MERCHANT NAME
    merchantName: z.string().trim().max(150).optional().nullable(),

    // DIRECTION
    direction: transactionDirectionSchema.optional(),

    // STATUS
    status: transactionStatusSchema.optional(),

    // DATE
    bookedAt: z.coerce.date().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field must be provided.",
  });
