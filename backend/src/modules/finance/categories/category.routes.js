import { Router } from "express";

import devWorkspace from "../../../middleware/devWorkspace.js";

import {
  createCategory,
  getCategories,
  getCategory,
  updateCategory,
  archiveCategory,
} from "./category.controller.js";

const router = Router();

// TEMPORARY DEVELOPMENT WORKSPACE
router.use(devWorkspace);

// CREATE CATEGORY
router.post("/", createCategory);

// GET ALL CATEGORIES
router.get("/", getCategories);

// GET ONE CATEGORY
router.get("/:categoryId", getCategory);

// UPDATE CATEGORY
router.patch("/:categoryId", updateCategory);

// ARCHIVE CATEGORY
router.delete("/:categoryId", archiveCategory);

export default router;
