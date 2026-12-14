import { Router } from "express";

import devWorkspace from "../../../middleware/devWorkspace.js";

import {
  createBill,
  getBills,
  getActiveBills,
  getMonthlyBills,
  getBill,
  updateBill,
  setBillActive,
  deleteBill,
} from "./bill.controller.js";

const router = Router();

router.use(devWorkspace);

// CREATE
router.post("/", createBill);

// ALL
router.get("/", getBills);

// ACTIVE
// Must appear before /:billId
router.get("/active", getActiveBills);

// MONTHLY SUMMARY
// Must appear before /:billId
router.get("/monthly", getMonthlyBills);

// ONE
router.get("/:billId", getBill);

// UPDATE
router.patch("/:billId", updateBill);

// ACTIVATE / PAUSE
router.patch("/:billId/active", setBillActive);

// ARCHIVE
router.delete("/:billId", deleteBill);

export default router;
