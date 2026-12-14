import { z } from "zod";

// MONTHLY PLAN QUERY

export const monthlyPlanQuerySchema = z.object({
  year: z.coerce
    .number()
    .int()
    .min(2000, "Year must be 2000 or later.")
    .max(2100, "Year cannot be later than 2100."),

  month: z.coerce
    .number()
    .int()
    .min(1, "Month must be between 1 and 12.")
    .max(12, "Month must be between 1 and 12."),
});
