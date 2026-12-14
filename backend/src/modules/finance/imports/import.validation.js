import { z } from "zod";

// MULTIPART BOOLEAN

const multipartBoolean = z.preprocess(
  (value) => {
    if (value === undefined || value === null || value === "") {
      return undefined;
    }

    if (value === true || value === "true") {
      return true;
    }

    if (value === false || value === "false") {
      return false;
    }

    return value;
  },

  z.boolean().optional(),
);

// CSV UPLOAD

export const importCsvSchema = z.object({
  accountId: z.string().trim().uuid("Account ID must be a valid UUID."),

  sourceBank: z.string().trim().min(1).max(100).optional(),

  useAI: multipartBoolean.default(true),
});

// IMPORT ID

export const importIdSchema = z.object({
  importId: z.string().uuid("Import ID must be a valid UUID."),
});

// IMPORT DECISION ACTIONS

export const importDecisionActionSchema = z.enum([
  "IMPORT",
  "CONFIRM_TRANSFER",
  "CONFIRM_CARD_PAYMENT",
  "CONFIRM_REFUND",
  "CONFIRM_REVERSAL",
  "IGNORE",
]);

// IMPORT DECISION

export const importDecisionSchema = z.object({
  rowNumber: z.coerce.number().int().min(1),

  action: importDecisionActionSchema,

  categoryId: z
    .string()
    .uuid("Category ID must be a valid UUID.")
    .optional()
    .nullable(),

  merchantName: z.string().trim().min(1).max(120).optional().nullable(),

  note: z.string().trim().max(300).optional().nullable(),
});

// SAVE IMPORT DECISIONS

export const importDecisionsSchema = z.object({
  decisions: z
    .array(importDecisionSchema)
    .min(1, "At least one decision is required.")
    .max(2000),
});
