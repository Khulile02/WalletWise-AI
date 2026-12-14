import { z } from "zod";

// SUGGESTION ENUMS
//
// Keep these aligned with schema.prisma.

const suggestionSourceSchema = z.enum([
  "IMPORT",
  "INSIGHT",
  "FORECAST",
  "PYTHON",
  "USER_ACTIVITY",
  "COMBINED",
]);

const suggestionTypeSchema = z.enum([
  "IMPORT_RESOLUTION",
  "RECURRING_BILL",
  "BUDGET_ADJUSTMENT",
  "GOAL_ADJUSTMENT",
  "DEBT_ADJUSTMENT",
  "QUICK_ACTION",
]);

const suggestionStatusSchema = z.enum([
  "PENDING",
  "ACCEPTED",
  "APPLIED",
  "DISMISSED",
  "SNOOZED",
  "EXPIRED",
]);

const suggestionSurfaceSchema = z.enum([
  "IMPORT_REVIEW",
  "INSIGHTS_FEED",
  "HOME_QUICK_ACTION",
  "COACH",
]);

const suggestionActionTypeSchema = z.enum([
  "RESOLVE_IMPORT_ROW",

  "CREATE_BILL",
  "UPDATE_BILL",

  "SET_CATEGORY_BUDGET",

  "UPDATE_GOAL_CONTRIBUTION",
  "UPDATE_DEBT_PAYMENT",

  "OPEN_COACH",
  "OPEN_BUDGET",
  "OPEN_BILLS",
  "OPEN_DEBTS",
  "ADD_EXPENSE",

  "NONE",
]);

// MERCHANT RESOLUTION ACTION
//
// Import Suggestions can:
//
// NONE
// → leave merchant unchanged.
//
// ASSIGN
// → use an existing WalletWise Merchant.
//
// CREATE
// → create a new Merchant after user approval.

const merchantResolutionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("NONE"),
  }),

  z.object({
    action: z.literal("ASSIGN"),

    merchantId: z.string().uuid(),
  }),

  z.object({
    action: z.literal("CREATE"),

    name: z.string().trim().min(1).max(120),

    defaultCategoryId: z.string().uuid().nullable().optional(),
  }),
]);

// CATEGORY RESOLUTION ACTION
//
// Category creation is deliberately explicit.
//
// Suggestions must NEVER silently create a Category.
//
// CREATE means:
//
// the stored Suggestion proposed the Category,
// the user explicitly accepted it,
// and the Action layer is now permitted to create it.

const categoryResolutionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("NONE"),
  }),

  z.object({
    action: z.literal("ASSIGN"),

    categoryId: z.string().uuid(),
  }),

  z.object({
    action: z.literal("CREATE"),

    name: z.string().trim().min(1).max(120),

    description: z.string().trim().max(500).nullable().optional(),

    categoryType: z.enum(["EXPENSE", "INCOME", "BOTH"]).default("EXPENSE"),
  }),
]);

// IMPORT RESOLUTION ACTION PAYLOAD
//
// This is stored inside Suggestion.actionPayload.
//
// Example:
//
// {
//   importBatchId: "...",
//   importRowId: "...",
//
//   merchant: {
//     action: "CREATE",
//     name: "WeBuyCars"
//   },
//
//   category: {
//     action: "ASSIGN",
//     categoryId: "..."
//   }
// }
//
// IMPORTANT:
//
// The browser will NOT send this when applying.
//
// The backend loads this trusted payload from the
// Suggestion record.

const importResolutionActionPayloadSchema = z.object({
  importBatchId: z.string().uuid(),

  importRowId: z.string().uuid(),

  merchant: merchantResolutionSchema.default({
    action: "NONE",
  }),

  category: categoryResolutionSchema.default({
    action: "NONE",
  }),
});

// IMPORT SUGGESTION CANDIDATE
//
// Internal contract used when Statement Intelligence
// produces something that WalletWise should turn into
// a Suggestion.

const importSuggestionCandidateSchema = z.object({
  importBatchId: z.string().uuid(),

  importRowId: z.string().uuid(),

  priority: z.coerce.number().int().min(0).default(1000),

  score: z.coerce.number().min(0).default(0),

  confidence: z.coerce.number().min(0).max(1).nullable().optional(),

  title: z.string().trim().min(1).max(200),

  message: z.string().trim().min(1).max(1000),

  actionLabel: z.string().trim().min(1).max(100),

  actionPayload: importResolutionActionPayloadSchema,

  evidence: z.record(z.string(), z.unknown()).nullable().optional(),
});

// ROUTE PARAMS

const suggestionIdSchema = z.object({
  suggestionId: z.string().uuid(),
});

// LIST SUGGESTIONS

const suggestionQuerySchema = z.object({
  status: suggestionStatusSchema.optional(),

  source: suggestionSourceSchema.optional(),

  type: suggestionTypeSchema.optional(),

  surface: suggestionSurfaceSchema.optional(),

  importBatchId: z.string().uuid().optional(),

  importRowId: z.string().uuid().optional(),

  limit: z.coerce.number().int().min(1).max(100).default(50),
});

// DISMISS

const dismissSuggestionSchema = z.object({
  reason: z.string().trim().max(500).nullable().optional(),
});

// SNOOZE
//
// We are not implementing User Activity yet,
// but defining this contract now avoids redesign later.

const snoozeSuggestionSchema = z.object({
  until: z.coerce.date(),
});

// EXPORTS

export {
  suggestionSourceSchema,
  suggestionTypeSchema,
  suggestionStatusSchema,
  suggestionSurfaceSchema,
  suggestionActionTypeSchema,
  merchantResolutionSchema,
  categoryResolutionSchema,
  importResolutionActionPayloadSchema,
  importSuggestionCandidateSchema,
  suggestionIdSchema,
  suggestionQuerySchema,
  dismissSuggestionSchema,
  snoozeSuggestionSchema,
};
