import { Router } from "express";

import devWorkspace from "../../../middleware/devWorkspace.js";

import { runMonthlyScenario } from "./scenario.controller.js";

const router = Router();

router.use(devWorkspace);

// MONTHLY WHAT-IF SCENARIO

router.post("/monthly", runMonthlyScenario);

export default router;
