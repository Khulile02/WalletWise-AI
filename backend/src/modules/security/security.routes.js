import { Router } from "express";

import securityController from "./security.controller.js";

import { authenticate } from "../../middleware/authenticate.js";

import {
  auditRateLimiter,
  mfaRateLimiter,
  mfaSetupRateLimiter,
  sensitiveSecurityRateLimiter,
} from "../../middleware/rateLimiter.js";

// ROUTER

const router = Router();

// AUTHENTICATION
//
// Every security route requires an authenticated,
// database-backed WalletWise session.
//
// Authentication must run BEFORE the authenticated
// rate limiters because those limiters use:
//
// req.auth.userId + current IP

router.use(authenticate);

// DEVICES

// ------------------------------------------------------
// LIST DEVICES
//
// Read-only security endpoint.
// ------------------------------------------------------

router.get(
  "/devices",

  securityController.getDevices,
);

// ------------------------------------------------------
// TRUST DEVICE
//
// Sensitive security state change.
// ------------------------------------------------------

router.post(
  "/devices/:deviceId/trust",

  sensitiveSecurityRateLimiter,

  securityController.trustDevice,
);

// ------------------------------------------------------
// REMOVE DEVICE TRUST
// ------------------------------------------------------

router.post(
  "/devices/:deviceId/untrust",

  sensitiveSecurityRateLimiter,

  securityController.untrustDevice,
);

// ------------------------------------------------------
// REVOKE DEVICE
//
// High-impact security operation.
//
// Revoking a device also invalidates its active sessions.
// ------------------------------------------------------

router.post(
  "/devices/:deviceId/revoke",

  sensitiveSecurityRateLimiter,

  securityController.revokeDevice,
);

// SECURITY AUDIT LOG

router.get(
  "/audit",

  auditRateLimiter,

  securityController.getAuditEvents,
);

// MFA

// ------------------------------------------------------
// MFA STATUS
//
// Read-only.
// ------------------------------------------------------

router.get(
  "/mfa/status",

  securityController.getMfaStatus,
);

// ------------------------------------------------------
// START TOTP SETUP
//
// Generates new MFA setup material.
//
// Separate limiter prevents repeatedly replacing the
// pending secret.
// ------------------------------------------------------

router.post(
  "/mfa/totp/setup",

  mfaSetupRateLimiter,

  securityController.setupTotp,
);

// ------------------------------------------------------
// VERIFY INITIAL TOTP SETUP
//
// Strict MFA attempt limiter.
// ------------------------------------------------------

router.post(
  "/mfa/totp/verify",

  mfaRateLimiter,

  securityController.verifyTotpSetup,
);

// ------------------------------------------------------
// VERIFY ACTIVE MFA
//
// Used for direct MFA verification / later step-up flows.
// ------------------------------------------------------

router.post(
  "/mfa/verify",

  mfaRateLimiter,

  securityController.verifyMfa,
);

// ------------------------------------------------------
// DISABLE MFA
//
// This needs BOTH:
//
// 1. MFA brute-force protection
// 2. sensitive security-action protection
//
// The MFA limiter is first because the submitted code is
// the credential being verified.
//
// sensitiveSecurityRateLimiter additionally limits the
// number of security-state changes attempted by the user.
// ------------------------------------------------------

router.post(
  "/mfa/totp/disable",

  mfaRateLimiter,

  sensitiveSecurityRateLimiter,

  securityController.disableTotp,
);

// EXPORT

export default router;
