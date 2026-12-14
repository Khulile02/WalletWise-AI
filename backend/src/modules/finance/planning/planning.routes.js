import { Router } from "express";

import devWorkspace from "../../../middleware/devWorkspace.js";

import { getMonthlyFinancialPlan } from "./planning.controller.js";

const router = Router();

// DEVELOPMENT WORKSPACE

router.use(devWorkspace);

// MONTHLY FINANCIAL PLAN
//
// GET
// /api/v1/planning/monthly?year=2026&month=10

router.get("/monthly", getMonthlyFinancialPlan);

export default router;
