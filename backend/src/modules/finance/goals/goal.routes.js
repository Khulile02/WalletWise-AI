import { Router } from "express";

import devWorkspace from "../../../middleware/devWorkspace.js";

import {
  createGoal,
  getGoals,
  getActiveGoals,
  getActiveGoalSummary,
  getGoal,
  updateGoal,
  setGoalActiveStatus,
  deleteGoal,
} from "./goal.controller.js";

const router = Router();

// DEVELOPMENT WORKSPACE
router.use(devWorkspace);

// CREATE
router.post("/", createGoal);

// GET ALL
router.get("/", getGoals);

// ACTIVE SUMMARY
// MUST COME BEFORE /:goalId
router.get("/active/summary", getActiveGoalSummary);

// GET ACTIVE
router.get("/active", getActiveGoals);

// GET ONE
router.get("/:goalId", getGoal);

// UPDATE
router.patch("/:goalId", updateGoal);

// ACTIVATE / DEACTIVATE
router.patch("/:goalId/active", setGoalActiveStatus);

// DELETE
router.delete("/:goalId", deleteGoal);

export default router;
