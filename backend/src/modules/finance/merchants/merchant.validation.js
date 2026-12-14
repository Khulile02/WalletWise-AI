import { z } from "zod";

// CREATE MERCHANT VALIDATION
export const createMerchantSchema = z.object({
  // MERCHANT NAME
  name: z.string().trim().min(1, "Merchant name is required.").max(150),

  // DEFAULT CATEGORY
  defaultCategoryId: z
    .string()
    .trim()
    .uuid("Default category ID must be a valid UUID.")
    .optional()
    .nullable(),
});

// UPDATE MERCHANT VALIDATION
export const updateMerchantSchema = z
  .object({
    // UPDATE MERCHANT NAME
    name: z.string().trim().min(1).max(150).optional(),

    // UPDATE DEFAULT CATEGORY
    defaultCategoryId: z
      .string()
      .trim()
      .uuid("Default category ID must be a valid UUID.")
      .nullable()
      .optional(),

    // UPDATE ACTIVE STATUS
    isActive: z.boolean().optional(),
  })

  // REQUIRE AT LEAST ONE FIELD
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field must be provided.",
  });
