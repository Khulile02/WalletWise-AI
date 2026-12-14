import { Router } from "express";

import devWorkspace from "../../../middleware/devWorkspace.js";

import { getMonthlyForecast } from "./forecast.controller.js";

const router = Router();

// TEMP DEVELOPMENT WORKSPACE

router.use(devWorkspace);

// MONTHLY FORECAST

router.get("/monthly", getMonthlyForecast);

export default router;
