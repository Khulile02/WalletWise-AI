import { Router } from "express";

import devWorkspace from "../../../middleware/devWorkspace.js";

import {
  createDebt,
  getDebts,
  getActiveDebts,
  getDebtSummary,
  getDebt,
  updateDebt,
  setDebtActive,
  deleteDebt,
} from "./debt.controller.js";

const router = Router();

// DEVELOPMENT WORKSPACE
router.use(devWorkspace);

// CREATE

router.post("/", createDebt);

// LIST

router.get("/", getDebts);

// ACTIVE
//
// Must be above /:debtId

router.get("/active", getActiveDebts);

// SUMMARY
//
// Must be above /:debtId

router.get("/summary", getDebtSummary);

// GET ONE

router.get("/:debtId", getDebt);

// UPDATE

router.patch("/:debtId", updateDebt);

// ACTIVE / INACTIVE

router.patch("/:debtId/active", setDebtActive);

// ARCHIVE

router.delete("/:debtId", deleteDebt);

export default router;
