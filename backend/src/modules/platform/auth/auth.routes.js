import express from "express";

import authController from "./auth.controller.js";

import { authenticate } from "../../../middleware/authenticate.js";

import {
  devSessionRateLimiter,
  refreshTokenRateLimiter,
  sensitiveSecurityRateLimiter,
} from "../../../middleware/rateLimiter.js";

// ROUTER

const router = express.Router();

// PUBLIC AUTH ENDPOINTS

// ------------------------------------------------------
// DEVELOPMENT SESSION
//
// LOCAL DEVELOPMENT ONLY.
//
// Rate limited by IP.
//
// auth.service.js must still reject this endpoint when:
//
// NODE_ENV=production
//
// This is temporary until the managed identity provider
// becomes the real WalletWise authentication entry point.
// ------------------------------------------------------

router.post(
  "/dev/session",

  devSessionRateLimiter,

  authController.createDevelopmentSession,
);

// ------------------------------------------------------
// REFRESH SESSION
//
// Access-token authentication is deliberately NOT
// required.
//
// A user's access token may have expired.
//
// The refresh token itself is the credential.
//
// Refresh flow:
//
// refresh token
//      ↓
// validate hash / session
//      ↓
// consume old refresh token
//      ↓
// issue new refresh token
//      ↓
// issue new access token
//
// Reuse detection remains the main security control.
//
// Rate limiting adds protection against automated abuse.
// ------------------------------------------------------

router.post(
  "/refresh",

  refreshTokenRateLimiter,

  authController.refreshSession,
);

// PROTECTED AUTH ENDPOINTS

// ------------------------------------------------------
// CURRENT USER
//
// GET /auth/me
//
// Returns:
//
// {
//   user: {
//     id,
//     email,
//     displayName
//   },
//   session,
//   workspace,
//   memberships
// }
// ------------------------------------------------------

router.get(
  "/me",

  authenticate,

  authController.getCurrentUser,
);

// ------------------------------------------------------
// UPDATE DISPLAY NAME
//
// PATCH /auth/me/display-name
//
// Body:
//
// {
//   "displayName": "Tito"
// }
//
// IMPORTANT:
//
// The authenticated User is derived from req.auth.
//
// Never accept:
//
// {
//   "userId": "..."
// }
//
// from the frontend.
// ------------------------------------------------------

router.patch(
  "/me/display-name",

  authenticate,

  sensitiveSecurityRateLimiter,

  authController.updateDisplayName,
);

// SESSION MANAGEMENT

// ------------------------------------------------------
// LIST SESSIONS
// ------------------------------------------------------

router.get(
  "/sessions",

  authenticate,

  authController.getSessions,
);

// ------------------------------------------------------
// REVOKE ONE SESSION
//
// Authentication must run before the authenticated-user
// rate limiter because the limiter uses:
//
// req.auth.userId + IP
// ------------------------------------------------------

router.delete(
  "/sessions/:sessionId",

  authenticate,

  sensitiveSecurityRateLimiter,

  authController.revokeSession,
);

// LOGOUT

// ------------------------------------------------------
// LOG OUT CURRENT SESSION
//
// Ordinary logout is deliberately not given the strict
// sensitive-action limiter.
//
// Authentication/session validation already protects it,
// and users should not be prevented from logging out.
// ------------------------------------------------------

router.post(
  "/logout",

  authenticate,

  authController.logout,
);

// ------------------------------------------------------
// LOG OUT ALL SESSIONS
//
// This is a high-impact account-security action.
//
// Rate limit after authentication.
// ------------------------------------------------------

router.post(
  "/logout-all",

  authenticate,

  sensitiveSecurityRateLimiter,

  authController.logoutAll,
);

// EXPORT

export default router;
