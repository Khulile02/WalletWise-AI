import { z } from "zod";

// MONTHLY INSIGHT PERIOD

export const insightPeriodSchema = z.object({
  year: z.coerce.number().int().min(2000).max(2100),

  month: z.coerce.number().int().min(1).max(12),
});
