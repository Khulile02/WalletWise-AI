import { z } from "zod";

// MONTHLY FORECAST
//
// asOf is optional.
// Normally WalletWise uses the current date.
//
// It is useful for:
// - testing
// - historical simulations
// - future scenario work later

export const forecastPeriodSchema = z.object({
  year: z.coerce.number().int().min(2000).max(2100),

  month: z.coerce.number().int().min(1).max(12),

  asOf: z.coerce.date().optional(),
});
