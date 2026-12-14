import { Router } from "express";

import devWorkspace from "../../../middleware/devWorkspace.js";

import {
  reviewStatement,
  approveStatement,
  commitStatement,
} from "./statement.controller.js";

const router = Router();

router.use(devWorkspace);

// REVIEW
//
// Rules + optional Groq.
// Nothing saved.

router.post("/review", reviewStatement);

// APPROVE
//
// User decisions are validated.
// Nothing saved.

router.post("/approve", approveStatement);

// COMMIT
//
// Approval is rebuilt server-side.
// Normal approved transactions are written.
//
// Confirmed internal transfers remain excluded from
// ordinary transactions in V1.

router.post("/commit", commitStatement);

export default router;
