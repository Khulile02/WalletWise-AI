// ROUTER IMPORT
import { Router } from "express";

// MIDDLEWARE IMPORT
import devWorkspace from "../../../middleware/devWorkspace.js";

// CONTROLLER IMPORT
import {
  createAccount,
  getAccounts,
  getAccount,
  updateAccount,
  archiveAccount,
} from "./account.controller.js";

const router = Router();

// TEMPORARY DEVELOPMENT WORKSPACE
router.use(devWorkspace);

// CREATE ACCOUNT
router.post("/", createAccount);

// GET ALL ACCOUNTS
router.get("/", getAccounts);

// GET ONE ACCOUNT
router.get("/:accountId", getAccount);

// UPDATE ACCOUNT
router.patch("/:accountId", updateAccount);

// ARCHIVE ACCOUNT
router.delete("/:accountId", archiveAccount);

// EXPORT THE ROUTER
export default router;
