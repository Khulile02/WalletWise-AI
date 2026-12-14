import { Router } from "express";

import devWorkspace from "../../../middleware/devWorkspace.js";

import { getMonthlyInsights } from "./insight.controller.js";

const router = Router();

// TEMP DEVELOPMENT WORKSPACE
router.use(devWorkspace);

// MONTHLY INSIGHTS

router.get("/monthly", getMonthlyInsights);

export default router;
