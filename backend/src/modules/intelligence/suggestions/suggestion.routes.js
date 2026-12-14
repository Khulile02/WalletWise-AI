import { Router } from "express";

// ======================================================
// SHARED AUTHENTICATION
//
// Development:
// Uses the temporary localhost testing configuration
// when DEV_DISABLE_AUTHENTICATION=true.
//
// Production:
// Uses normal JWT, active Session and Workspace
// membership verification.
//
// Do not implement separate authentication here.
// ======================================================

import authenticate from "../../../middleware/authenticate.js";

// ======================================================
// SUGGESTION CONTROLLER
// ======================================================

import {
  createSuggestions,
  refreshSuggestions,
  getOngoingSuggestionFeed,
  getSuggestions,
  getSuggestionById,
  getImportSuggestionsForBatch,
  applySuggestionAction,
  dismissSuggestionAction,
} from "./suggestion.controller.js";

// ======================================================
// ROUTER
// ======================================================

const router = Router();

// ======================================================
// PROTECTED SUGGESTION MIDDLEWARE
//
// authenticate.js sets:
//
// req.auth
// req.user
// req.session
// req.workspaceId
// req.workspace
//
// The authenticated user's actual Workspace
// membership determines which Workspace is used.
//
// Never trust a workspaceId from the body or query.
// ======================================================

const protectedSuggestionRoute = [authenticate];

// ======================================================
// LEGACY DIRECT PYTHON SUGGESTIONS
//
// POST /suggestions
// POST /suggestions/generate
//
// These endpoints retain their existing public
// behaviour for compatibility.
//
// They do not modify financial records.
// ======================================================

router.post("/", createSuggestions);

router.post("/generate", createSuggestions);

// ======================================================
// REFRESH ONGOING SUGGESTIONS
//
// POST /suggestions/refresh
//
// Recalculates financial recommendations using:
//
// Transactions
// Financial Planning
// Insights
// Forecasting
// Python recurring-payment analysis
// ======================================================

router.post("/refresh", ...protectedSuggestionRoute, refreshSuggestions);

// ======================================================
// GET ONGOING SUGGESTIONS
//
// GET /suggestions/ongoing
//
// Supports:
//
// ?year=2026&month=10
// ?status=PENDING
// ?limit=20
// ?activityLookbackDays=30
//
// The controller accepts the reporting period.
// The service must apply the period filter.
// ======================================================

router.get("/ongoing", ...protectedSuggestionRoute, getOngoingSuggestionFeed);

// ======================================================
// GET IMPORT SUGGESTIONS
//
// GET /suggestions/import/:importBatchId
// ======================================================

router.get(
  "/import/:importBatchId",
  ...protectedSuggestionRoute,
  getImportSuggestionsForBatch,
);

// ======================================================
// LIST SUGGESTIONS
//
// GET /suggestions
//
// Workspace-scoped listing.
// ======================================================

router.get("/", ...protectedSuggestionRoute, getSuggestions);

// ======================================================
// APPLY SUGGESTION
//
// POST /suggestions/:suggestionId/apply
//
// The backend reloads the stored suggestion
// and its trusted action payload.
//
// The frontend does not supply financial
// mutation instructions.
// ======================================================

router.post(
  "/:suggestionId/apply",
  ...protectedSuggestionRoute,
  applySuggestionAction,
);

// ======================================================
// DISMISS SUGGESTION
//
// POST /suggestions/:suggestionId/dismiss
//
// Changes suggestion status only.
// Does not modify financial data.
// ======================================================

router.post(
  "/:suggestionId/dismiss",
  ...protectedSuggestionRoute,
  dismissSuggestionAction,
);

// ======================================================
// GET SUGGESTION BY ID
//
// Keep this route after specific paths such as:
//
// /ongoing
// /refresh
// /import/:importBatchId
// ======================================================

router.get("/:suggestionId", ...protectedSuggestionRoute, getSuggestionById);

// ======================================================
// EXPORT
// ======================================================

export default router;
