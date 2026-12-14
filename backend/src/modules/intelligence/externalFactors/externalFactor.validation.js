import { z } from "zod";

// TYPES

const externalFactorTypes = [
  "INFLATION",
  "INTEREST_RATE",
  "FUEL_PRICE",
  "ELECTRICITY",
  "EXCHANGE_RATE",
];

const externalFactorSources = ["MANUAL", "SYSTEM", "API"];

// PERCENTAGE CHANGE
//
// Allows positive and negative values.
//
// Examples:
// 6
// 6.5
// -3
// 0.25

const percentageSchema = z
  .union([z.string(), z.number()])
  .transform((value) => String(value))
  .refine((value) => /^-?\d+(\.\d{1,4})?$/.test(value), {
    message:
      "Change percentage must be a valid number with up to 4 decimal places.",
  })
  .refine(
    (value) => {
      const number = Number(value);

      return number >= -100 && number <= 1000;
    },
    {
      message: "Change percentage must be between -100 and 1000.",
    },
  );

// CREATE

export const createExternalFactorSchema = z.object({
  type: z.enum(externalFactorTypes),

  year: z.coerce.number().int().min(2000).max(2100),

  month: z.coerce.number().int().min(1).max(12),

  changePercentage: percentageSchema,

  source: z.enum(externalFactorSources).default("MANUAL"),

  note: z.string().trim().max(500).nullable().optional(),

  isActive: z.boolean().default(true),
});

// UPDATE

export const updateExternalFactorSchema = z
  .object({
    changePercentage: percentageSchema.optional(),

    source: z.enum(externalFactorSources).optional(),

    note: z.string().trim().max(500).nullable().optional(),

    isActive: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field must be provided.",
  });

// ID

export const externalFactorIdSchema = z.object({
  factorId: z.string().uuid("External factor ID must be a valid UUID."),
});

// PERIOD

export const externalFactorPeriodSchema = z.object({
  year: z.coerce.number().int().min(2000).max(2100),

  month: z.coerce.number().int().min(1).max(12),
});
