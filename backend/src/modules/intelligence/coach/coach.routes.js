import { Router } from "express";

import devWorkspace from "../../../middleware/devWorkspace.js";

import { authenticate } from "../../../middleware/authenticate.js";

import { getCoachStatus, sendCoachMessage } from "./coach.controller.js";

// ROUTER

const router = Router();

// COACH STATUS
//
// Status remains public.
// It only reports whether the Coach is configured.

router.get(
  "/status",

  getCoachStatus,
);

// SEND MESSAGE
//
// Protected flow:
//
// Bearer token
//      ↓
// authenticate
//      ↓
// req.auth + req.user + req.session
//      ↓
// development Workspace
//      ↓
// Coach controller
//
// The controller can now safely read:
//
// req.auth.userId
// req.user.displayName
// req.workspaceId

router.post(
  "/message",

  authenticate,

  devWorkspace,

  sendCoachMessage,
);

// EXPORT

export default router;
