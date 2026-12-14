import categoryService from "./category.service.js";

import {
  createCategorySchema,
  updateCategorySchema,
} from "./category.validation.js";

// CREATE CATEGORY
export const createCategory = async (req, res, next) => {
  try {
    const categoryData = createCategorySchema.parse(req.body);

    const category = await categoryService.createCategory(
      req.workspaceId,
      categoryData,
    );

    res.status(201).json({
      success: true,
      data: category,
    });
  } catch (error) {
    next(error);
  }
};

// GET ALL CATEGORIES
export const getCategories = async (req, res, next) => {
  try {
    const categories = await categoryService.getCategories(req.workspaceId);

    res.status(200).json({
      success: true,
      data: categories,
    });
  } catch (error) {
    next(error);
  }
};

// GET ONE CATEGORY
export const getCategory = async (req, res, next) => {
  try {
    const { categoryId } = req.params;

    const category = await categoryService.getCategory(
      req.workspaceId,
      categoryId,
    );

    res.status(200).json({
      success: true,
      data: category,
    });
  } catch (error) {
    next(error);
  }
};

// UPDATE CATEGORY
export const updateCategory = async (req, res, next) => {
  try {
    const { categoryId } = req.params;

    const categoryData = updateCategorySchema.parse(req.body);

    const category = await categoryService.updateCategory(
      req.workspaceId,
      categoryId,
      categoryData,
    );

    res.status(200).json({
      success: true,
      data: category,
    });
  } catch (error) {
    next(error);
  }
};

// ARCHIVE CATEGORY
export const archiveCategory = async (req, res, next) => {
  try {
    const { categoryId } = req.params;

    const category = await categoryService.archiveCategory(
      req.workspaceId,
      categoryId,
    );

    res.status(200).json({
      success: true,
      message: "Category archived successfully.",
      data: category,
    });
  } catch (error) {
    next(error);
  }
};
