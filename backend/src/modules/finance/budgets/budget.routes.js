import { Router } from "express";

import devWorkspace from "../../../middleware/devWorkspace.js";

import {
  createBudget,
  getBudgets,
  getBudgetByPeriod,
  getBudget,
  updateBudget,
  deleteBudget,
} from "./budget.controller.js";

const router = Router();

// DEVELOPMENT WORKSPACE
router.use(devWorkspace);

// CREATE NEW VERSION
router.post("/", createBudget);

// GET ALL VERSIONS
router.get("/", getBudgets);

// GET BUDGET APPLICABLE TO MONTH
// MUST COME BEFORE /:budgetId
router.get("/current", getBudgetByPeriod);

// GET VERSION
router.get("/:budgetId", getBudget);

// CORRECT EXISTING VERSION
router.patch("/:budgetId", updateBudget);

// DELETE VERSION
router.delete("/:budgetId", deleteBudget);

export default router;
