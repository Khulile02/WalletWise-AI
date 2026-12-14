import categoryRepository from "./category.repository.js";

// FORMAT CATEGORY

const mapCategory = (category) => {
  return {
    id: category.id,

    name: category.name,

    description: category.description,

    categoryType: category.categoryType,

    isActive: category.isActive,

    transactionCount: category._count?.transactions ?? 0,

    createdAt: category.createdAt,

    updatedAt: category.updatedAt,
  };
};

// FIND CATEGORY BY NAME
//
// Important for Suggestions.
//
// Example:
//
// AI understands:
// "WEBUY CARS MIDRAND"
//
// Suggested category:
// "Automotive"
//
// Before suggesting that WalletWise should create a new
// category, Suggestions asks:
//
// "Does Automotive already exist?"
//
// The Suggestion layer must not access CategoryRepository
// directly.

const findCategoryByName = async (workspaceId, name) => {
  const categoryName = String(name ?? "").trim();

  if (!categoryName) {
    return null;
  }

  const category = await categoryRepository.findByName(
    workspaceId,
    categoryName,
  );

  if (!category) {
    return null;
  }

  // Reload using the normal detail query so callers get
  // the normal Category response shape where possible.
  const detailedCategory = await categoryRepository.findById(
    workspaceId,
    category.id,
  );

  return mapCategory(detailedCategory ?? category);
};

// CREATE CATEGORY
//
// Standard explicit Category creation.
//
// Duplicate category:
// → 409
//
// This behaviour remains useful for the normal Category
// API.

const createCategory = async (workspaceId, categoryData) => {
  const name = String(categoryData.name ?? "").trim();

  if (!name) {
    const error = new Error("Category name is required.");

    error.statusCode = 400;

    throw error;
  }

  // PREVENT DUPLICATE CATEGORY NAMES
  const existingCategory = await categoryRepository.findByName(
    workspaceId,
    name,
  );

  if (existingCategory) {
    const error = new Error("Category already exists.");

    error.statusCode = 409;

    throw error;
  }

  const category = await categoryRepository.create(workspaceId, {
    ...categoryData,

    name,
  });

  return mapCategory(category);
};

// RESOLVE CATEGORY
//
// Used by Suggestions.
//
// IMPORTANT:
//
// Category creation is intentionally more conservative
// than Merchant creation.
//
// By default:
//
// existing category
// → return it.
//
// missing category
// → DO NOT create it.
//
// Only when a stored, user-approved Suggestion explicitly
// requests category creation do we pass:
//
// createIfMissing: true
//
// Example:
//
// Suggestion:
//
// "WalletWise cannot find a suitable category.
//  Create 'Vehicle Purchase' and apply it?"
//
// User presses:
//
// [ Create & Apply ]
//
// Then:
//
// resolveCategory({
//   name: "Vehicle Purchase",
//   categoryType: "EXPENSE",
//   createIfMissing: true
// })
//

const resolveCategory = async (
  workspaceId,
  {
    name,

    description = null,

    categoryType = "EXPENSE",

    createIfMissing = false,
  },
) => {
  const categoryName = String(name ?? "").trim();

  if (!categoryName) {
    const error = new Error("Category name is required.");

    error.statusCode = 400;

    throw error;
  }

  // ====================================================
  // EXISTING
  // ====================================================

  const existing = await findCategoryByName(workspaceId, categoryName);

  if (existing) {
    return {
      created: false,

      missing: false,

      // Do not automatically reactivate archived
      // categories. That should be a separate explicit
      // action later if required.
      requiresReactivation: existing.isActive === false,

      category: existing,
    };
  }

  // ====================================================
  // CREATION NOT APPROVED
  // ====================================================

  if (!createIfMissing) {
    return {
      created: false,

      missing: true,

      requiresReactivation: false,

      category: null,
    };
  }

  // ====================================================
  // CREATE
  //
  // Reaching this branch means the Suggestion Action has
  // already been explicitly approved by the user.
  // ====================================================

  const category = await categoryRepository.create(workspaceId, {
    name: categoryName,

    description,

    categoryType,
  });

  return {
    created: true,

    missing: false,

    requiresReactivation: false,

    category: mapCategory(category),
  };
};

// GET ALL CATEGORIES

const getCategories = async (workspaceId) => {
  const categories = await categoryRepository.findAll(workspaceId);

  return categories.map(mapCategory);
};

// GET ONE CATEGORY

const getCategory = async (workspaceId, categoryId) => {
  const category = await categoryRepository.findById(workspaceId, categoryId);

  if (!category) {
    const error = new Error("Category not found.");

    error.statusCode = 404;

    throw error;
  }

  return mapCategory(category);
};

// UPDATE CATEGORY

const updateCategory = async (workspaceId, categoryId, categoryData) => {
  if (categoryData.name) {
    const name = String(categoryData.name).trim();

    const categoryWithSameName = await categoryRepository.findByName(
      workspaceId,
      name,
    );

    if (categoryWithSameName && categoryWithSameName.id !== categoryId) {
      const error = new Error("Category already exists.");

      error.statusCode = 409;

      throw error;
    }

    categoryData = {
      ...categoryData,

      name,
    };
  }

  const category = await categoryRepository.update(
    workspaceId,
    categoryId,
    categoryData,
  );

  if (!category) {
    const error = new Error("Category not found.");

    error.statusCode = 404;

    throw error;
  }

  return mapCategory(category);
};

// ARCHIVE CATEGORY

const archiveCategory = async (workspaceId, categoryId) => {
  const category = await categoryRepository.archive(workspaceId, categoryId);

  if (!category) {
    const error = new Error("Category not found.");

    error.statusCode = 404;

    throw error;
  }

  return mapCategory(category);
};

// EXPORT CATEGORY SERVICE

const categoryService = {
  createCategory,

  // Used when Suggestions needs to determine whether a
  // proposed category already exists.
  findCategoryByName,

  // Used by approved one-click Suggestion actions.
  resolveCategory,

  getCategories,

  getCategory,

  updateCategory,

  archiveCategory,
};

export default categoryService;
