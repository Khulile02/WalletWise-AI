import { Router } from "express";

import devWorkspace from "../../../middleware/devWorkspace.js";

import {
  createTransaction,
  getTransactions,
  getTransaction,
  updateTransaction,
  deleteTransaction,
} from "./transaction.controller.js";

const router = Router();

// APPLY TEMPORARY DEVELOPMENT WORKSPACE TO ALL TRANSACTION ROUTES
router.use(devWorkspace);

// CREATE A NEW TRANSACTION
router.post("/", createTransaction);

// GET ALL TRANSACTIONS
router.get("/", getTransactions);

// GET ONE TRANSACTION
router.get("/:transactionId", getTransaction);

// UPDATE A TRANSACTION
router.patch("/:transactionId", updateTransaction);

// DELETE A TRANSACTION
router.delete("/:transactionId", deleteTransaction);

export default router;
