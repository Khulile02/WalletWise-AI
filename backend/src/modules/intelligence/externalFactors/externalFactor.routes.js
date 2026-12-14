import { Router } from "express";

import devWorkspace from "../../../middleware/devWorkspace.js";

import {
  createExternalFactor,
  getExternalFactors,
  getMonthlyExternalFactors,
  getExternalFactor,
  updateExternalFactor,
  deleteExternalFactor,
} from "./externalFactor.controller.js";

const router = Router();

router.use(devWorkspace);

// CREATE
router.post("/", createExternalFactor);

// ALL
router.get("/", getExternalFactors);

// MONTHLY
// Must be before /:factorId
router.get("/monthly", getMonthlyExternalFactors);

// ONE
router.get("/:factorId", getExternalFactor);

// UPDATE
router.patch("/:factorId", updateExternalFactor);

// ARCHIVE
router.delete("/:factorId", deleteExternalFactor);

export default router;
