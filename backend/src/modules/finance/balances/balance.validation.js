import { z } from "zod";

// ACCOUNT ID

export const accountIdSchema = z.object({
  accountId: z.string().trim().uuid("Account ID must be a valid UUID."),
});

// BALANCE AMOUNT
//
// Negative balances are allowed because a current
// account may be overdrawn.

const balanceAmountSchema = z
  .union([z.string(), z.number()])
  .transform((value) => String(value))
  .refine((value) => /^-?\d+(\.\d{1,2})?$/.test(value), {
    message:
      "Balance must be a valid monetary amount with up to 2 decimal places.",
  });

// RECORD BALANCE

export const recordBalanceSchema = z.object({
  amount: balanceAmountSchema,

  basis: z
    .enum(["AVAILABLE", "LEDGER", "USER_ENTERED"])
    .default("USER_ENTERED"),

  asOf: z.coerce.date().optional(),
});
