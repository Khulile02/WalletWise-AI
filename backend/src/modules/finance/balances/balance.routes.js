import { Router } from "express";

import devWorkspace from "../../../middleware/devWorkspace.js";

import { getRemaining, recordBalance } from "./balance.controller.js";

const router = Router();

router.use(devWorkspace);

// REMAINING

router.get("/remaining", getRemaining);

// MANUAL / BANK BALANCE SNAPSHOT

router.post("/:accountId", recordBalance);

export default router;
