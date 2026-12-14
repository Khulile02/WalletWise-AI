import { Router } from "express";

import devWorkspace from "../../../middleware/devWorkspace.js";

import {
  getSummary,
  getCategoryBreakdown,
  getMerchantBreakdown,
  getMonthlyTrend,
} from "./analytics.controller.js";

const router = Router();

// DEVELOPMENT WORKSPACE
router.use(devWorkspace);

// SUMMARY
router.get("/summary", getSummary);

// CATEGORY BREAKDOWN
router.get("/categories", getCategoryBreakdown);

// MERCHANT BREAKDOWN
router.get("/merchants", getMerchantBreakdown);

// MONTHLY TREND
router.get("/monthly", getMonthlyTrend);

export default router;
