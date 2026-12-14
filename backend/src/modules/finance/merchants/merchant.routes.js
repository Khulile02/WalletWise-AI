import { Router } from "express";

import devWorkspace from "../../../middleware/devWorkspace.js";

import {
  createMerchant,
  getMerchants,
  getMerchant,
  updateMerchant,
  archiveMerchant,
} from "./merchant.controller.js";

const router = Router();

// TEMPORARY DEVELOPMENT WORKSPACE
router.use(devWorkspace);

// CREATE MERCHANT
router.post("/", createMerchant);

// GET ALL MERCHANTS
router.get("/", getMerchants);

// GET ONE MERCHANT
router.get("/:merchantId", getMerchant);

// UPDATE MERCHANT
router.patch("/:merchantId", updateMerchant);

// ARCHIVE MERCHANT
router.delete("/:merchantId", archiveMerchant);

export default router;
