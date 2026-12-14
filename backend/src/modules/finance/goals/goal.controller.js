import goalService from "./goal.service.js";

import {
  createGoalSchema,
  updateGoalSchema,
  goalActiveSchema,
  goalIdSchema,
} from "./goal.validation.js";

// CREATE
export const createGoal = async (req, res, next) => {
  try {
    const goalData = createGoalSchema.parse(req.body);

    const goal = await goalService.createGoal(req.workspaceId, goalData);

    res.status(201).json({
      success: true,
      data: goal,
    });
  } catch (error) {
    next(error);
  }
};

// GET ALL
export const getGoals = async (req, res, next) => {
  try {
    const goals = await goalService.getGoals(req.workspaceId);

    res.status(200).json({
      success: true,
      data: goals,
    });
  } catch (error) {
    next(error);
  }
};

// GET ACTIVE
export const getActiveGoals = async (req, res, next) => {
  try {
    const goals = await goalService.getActiveGoals(req.workspaceId);

    res.status(200).json({
      success: true,
      data: goals,
    });
  } catch (error) {
    next(error);
  }
};

// GET ACTIVE SUMMARY
export const getActiveGoalSummary = async (req, res, next) => {
  try {
    const summary = await goalService.getActiveGoalSummary(req.workspaceId);

    res.status(200).json({
      success: true,
      data: summary,
    });
  } catch (error) {
    next(error);
  }
};

// GET ONE
export const getGoal = async (req, res, next) => {
  try {
    const { goalId } = goalIdSchema.parse(req.params);

    const goal = await goalService.getGoal(req.workspaceId, goalId);

    res.status(200).json({
      success: true,
      data: goal,
    });
  } catch (error) {
    next(error);
  }
};

// UPDATE
export const updateGoal = async (req, res, next) => {
  try {
    const { goalId } = goalIdSchema.parse(req.params);

    const goalData = updateGoalSchema.parse(req.body);

    const goal = await goalService.updateGoal(
      req.workspaceId,
      goalId,
      goalData,
    );

    res.status(200).json({
      success: true,
      data: goal,
    });
  } catch (error) {
    next(error);
  }
};

// CHANGE ACTIVE STATUS
export const setGoalActiveStatus = async (req, res, next) => {
  try {
    const { goalId } = goalIdSchema.parse(req.params);

    const { isActive } = goalActiveSchema.parse(req.body);

    const goal = await goalService.setGoalActiveStatus(
      req.workspaceId,
      goalId,
      isActive,
    );

    res.status(200).json({
      success: true,
      data: goal,
    });
  } catch (error) {
    next(error);
  }
};

// DELETE
export const deleteGoal = async (req, res, next) => {
  try {
    const { goalId } = goalIdSchema.parse(req.params);

    await goalService.deleteGoal(req.workspaceId, goalId);

    res.status(200).json({
      success: true,
      message: "Goal deleted successfully.",
    });
  } catch (error) {
    next(error);
  }
};
