import budgetService from "./budget.service.js";

import {
  createBudgetSchema,
  updateBudgetSchema,
  budgetIdSchema,
  budgetPeriodSchema,
} from "./budget.validation.js";

// CREATE NEW BUDGET VERSION

export const createBudget = async (req, res, next) => {
  try {
    const budgetData = createBudgetSchema.parse(req.body);

    const budget = await budgetService.createBudget(
      req.workspaceId,
      budgetData,
    );

    res.status(201).json({
      success: true,
      data: budget,
    });
  } catch (error) {
    next(error);
  }
};

// GET ALL BUDGET VERSIONS

export const getBudgets = async (req, res, next) => {
  try {
    const budgets = await budgetService.getBudgets(req.workspaceId);

    res.status(200).json({
      success: true,
      data: budgets,
    });
  } catch (error) {
    next(error);
  }
};

// GET BUDGET APPLICABLE TO MONTH

export const getBudgetByPeriod = async (req, res, next) => {
  try {
    const { year, month } = budgetPeriodSchema.parse(req.query);

    const budget = await budgetService.getBudgetByPeriod(
      req.workspaceId,
      year,
      month,
    );

    res.status(200).json({
      success: true,
      data: budget,
    });
  } catch (error) {
    next(error);
  }
};

// GET VERSION BY ID

export const getBudget = async (req, res, next) => {
  try {
    const { budgetId } = budgetIdSchema.parse(req.params);

    const budget = await budgetService.getBudget(req.workspaceId, budgetId);

    res.status(200).json({
      success: true,
      data: budget,
    });
  } catch (error) {
    next(error);
  }
};

// CORRECT EXISTING VERSION

export const updateBudget = async (req, res, next) => {
  try {
    const { budgetId } = budgetIdSchema.parse(req.params);

    const budgetData = updateBudgetSchema.parse(req.body);

    const budget = await budgetService.updateBudget(
      req.workspaceId,
      budgetId,
      budgetData,
    );

    res.status(200).json({
      success: true,
      data: budget,
    });
  } catch (error) {
    next(error);
  }
};

// DELETE VERSION

export const deleteBudget = async (req, res, next) => {
  try {
    const { budgetId } = budgetIdSchema.parse(req.params);

    await budgetService.deleteBudget(req.workspaceId, budgetId);

    res.status(200).json({
      success: true,
      message: "Budget version deleted successfully.",
    });
  } catch (error) {
    next(error);
  }
};
