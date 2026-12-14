import { z } from "zod";

// CHECKING THE CATEGORY TYPE
const categoryTypeSchema = z.enum(["EXPENSE", "INCOME", "BOTH"]);

// CREATE CATEGORY VALIDATION
export const createCategorySchema = z.object({
  // CATEGORY NAME
  name: z.string().trim().min(1, "Category name is required.").max(100),

  // CATEGORY DESCRIPTION
  description: z.string().trim().max(255).optional().nullable(),

  // CATEGORY TYPE
  categoryType: categoryTypeSchema,
});

// UPDATE CATEGORY VALIDATION
export const updateCategorySchema = z
  .object({
    // UPDATE CATEGORY NAME
    name: z.string().trim().min(1).max(100).optional(),

    // UPDATE DESCRIPTION
    description: z.string().trim().max(255).nullable().optional(),

    // UPDATE CATEGORY TYPE
    categoryType: categoryTypeSchema.optional(),

    // UPDATE ACTIVE STATUS
    isActive: z.boolean().optional(),
  })

  // REQUIRE AT LEAST ONE UPDATE
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field must be provided.",
  });
