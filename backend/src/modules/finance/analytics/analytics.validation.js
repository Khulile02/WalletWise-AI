import { z } from "zod";

// DATE FORMAT
const dateSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must use YYYY-MM-DD format.");

// ANALYTICS QUERY
export const analyticsQuerySchema = z
  .object({
    // OPTIONAL ACCOUNT
    accountId: z
      .string()
      .trim()
      .uuid("Account ID must be a valid UUID.")
      .optional(),

    // OPTIONAL START DATE
    from: dateSchema.optional(),

    // OPTIONAL END DATE
    to: dateSchema.optional(),
  })
  .refine(
    (data) => {
      if (!data.from || !data.to) {
        return true;
      }

      return new Date(data.from) <= new Date(data.to);
    },
    {
      message: "From date cannot be after to date.",
      path: ["from"],
    },
  );
