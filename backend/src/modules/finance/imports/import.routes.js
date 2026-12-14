import { Router } from "express";

import multer from "multer";

import devWorkspace from "../../../middleware/devWorkspace.js";

import {
  importCsv,
  listImports,
  getImport,
  saveImportDecisions,
  commitImport,
} from "./import.controller.js";

const router = Router();

// MEMORY UPLOAD

const upload = multer({
  storage: multer.memoryStorage(),

  limits: {
    fileSize: 5 * 1024 * 1024,
  },
});

// WORKSPACE

router.use(devWorkspace);

// IMPORT ROUTES

// Upload + parse + statement review
router.post("/csv", upload.single("file"), importCsv);

// Import history
router.get("/", listImports);

// Review one import
router.get("/:importId", getImport);

// Save user review decisions
router.post("/:importId/decisions", saveImportDecisions);

// Commit reviewed import
router.post("/:importId/commit", commitImport);

export default router;
