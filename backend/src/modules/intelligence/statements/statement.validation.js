import { z } from "zod";

// MONEY

const moneySchema = z
  .union([z.string(), z.number()])
  .transform((value) => String(value).trim().replace(/,/g, ""))
  .refine((value) => /^\d+(\.\d{1,2})?$/.test(value), {
    message: "Amount must be a valid non-negative monetary value.",
  });

// SIGNED MONEY

const signedMoneySchema = z
  .union([z.string(), z.number()])
  .transform((value) => String(value).trim().replace(/,/g, ""))
  .refine((value) => /^-?\d+(\.\d{1,2})?$/.test(value), {
    message: "Balance must be a valid monetary value.",
  });

// STATEMENT TRANSACTION

export const statementTransactionSchema = z.object({
  bookedAt: z.coerce.date(),

  description: z.string().trim().min(1).max(500),

  amount: moneySchema,

  direction: z.enum(["INFLOW", "OUTFLOW"]),

  reference: z.string().trim().max(250).optional().nullable(),

  balance: signedMoneySchema.optional().nullable(),

  sourceBank: z.string().trim().max(100).optional().nullable(),
});

// STATEMENT REVIEW

export const statementReviewSchema = z.object({
  sourceBank: z.string().trim().max(100).optional().nullable(),

  useAI: z.boolean().optional().default(true),

  transactions: z
    .array(statementTransactionSchema)
    .min(1, "At least one transaction is required.")
    .max(2000, "A maximum of 2000 transactions can be reviewed at once."),
});

// APPROVAL DECISION

export const statementApprovalDecisionSchema = z.object({
  rowNumber: z.coerce.number().int().min(1),

  action: z.enum(["IMPORT", "CONFIRM_TRANSFER", "IGNORE"]),

  categoryId: z.string().uuid().optional().nullable(),

  merchantName: z.string().trim().min(1).max(120).optional().nullable(),

  note: z.string().trim().max(300).optional().nullable(),
});

// APPROVAL

export const statementApprovalSchema = z.object({
  sourceBank: z.string().trim().max(100).optional().nullable(),

  accountId: z.string().uuid(),

  transactions: z
    .array(statementTransactionSchema)
    .min(1, "At least one transaction is required.")
    .max(2000, "A maximum of 2000 transactions can be approved at once."),

  decisions: z
    .array(statementApprovalDecisionSchema)
    .max(2000)
    .optional()
    .default([]),
});

// COMMIT
//
// Commit intentionally accepts the SAME information as
// approval.
//
// We do NOT accept an arbitrary importReadyTransactions
// array from the browser.
//
// WalletWise reconstructs and validates approval again.

export const statementCommitSchema = statementApprovalSchema;
