import deviceService from "./device.service.js";

import auditService, {
  SECURITY_EVENTS,
  SECURITY_SEVERITY,
} from "./audit.service.js";

import mfaService from "./mfa.service.js";

import securityValidation from "./security.validation.js";

// SECURITY RESPONSE
//
// Security endpoints may contain:
//
// - device information
// - IP addresses
// - audit events
// - MFA setup secrets
//
// Never allow these responses to be cached.

const disableCaching = (res) => {
  res.set("Cache-Control", "no-store, private");

  res.set("Pragma", "no-cache");

  res.set("Expires", "0");
};

// AUDIT CONTEXT
//
// IMPORTANT:
//
// Use the CURRENT request network information first.
//
// Session.ipAddress and Session.userAgent describe the
// session when it was created and may be stale.

const getAuditContext = (req) => {
  const currentIpAddress =
    req.ip ?? req.socket?.remoteAddress ?? req.session?.ipAddress ?? null;

  const currentUserAgent =
    req.headers?.["user-agent"] ?? req.session?.userAgent ?? null;

  return {
    userId: req.auth?.userId ?? null,

    sessionId: req.auth?.sessionId ?? null,

    deviceId: req.auth?.deviceId ?? req.session?.deviceId ?? null,

    ipAddress: currentIpAddress,

    userAgent: currentUserAgent,
  };
};

// MFA FAILURE AUDIT
//
// Do not create MFA_FAILED events for ordinary malformed
// requests or internal configuration failures.
//
// Record actual authentication failures.

const shouldAuditMfaFailure = (error) => {
  return Boolean(
    error?.code === "INVALID_MFA_CODE" || error?.statusCode === 401,
  );
};

const recordMfaFailureSafely = async (req, action, error) => {
  if (!shouldAuditMfaFailure(error)) {
    return;
  }

  await auditService.recordSafely({
    ...getAuditContext(req),

    eventType: SECURITY_EVENTS.MFA_FAILED,

    severity: SECURITY_SEVERITY.WARNING,

    metadata: {
      action,
    },
  });
};

// GET DEVICES

const getDevices = async (req, res, next) => {
  try {
    disableCaching(res);

    const devices = await deviceService.getUserDevices({
      userId: req.auth.userId,

      currentDeviceId: req.auth?.deviceId ?? req.session?.deviceId ?? null,
    });

    return res.status(200).json({
      success: true,

      data: {
        count: devices.length,

        devices,
      },
    });
  } catch (error) {
    return next(error);
  }
};

// TRUST DEVICE

const trustDevice = async (req, res, next) => {
  try {
    disableCaching(res);

    const deviceId = securityValidation.requireDeviceId(req.params.deviceId);

    const result = await deviceService.trustDevice({
      userId: req.auth.userId,

      deviceId,
    });

    // Record state transition only.
    if (!result.alreadyTrusted) {
      await auditService.recordSafely({
        ...getAuditContext(req),

        deviceId,

        eventType: SECURITY_EVENTS.DEVICE_TRUSTED,

        severity: SECURITY_SEVERITY.INFO,
      });
    }

    return res.status(200).json({
      success: true,

      data: {
        message: result.alreadyTrusted
          ? "Device is already trusted."
          : "Device trusted successfully.",

        deviceId,

        alreadyTrusted: result.alreadyTrusted,
      },
    });
  } catch (error) {
    return next(error);
  }
};

// UNTRUST DEVICE

const untrustDevice = async (req, res, next) => {
  try {
    disableCaching(res);

    const deviceId = securityValidation.requireDeviceId(req.params.deviceId);

    const result = await deviceService.untrustDevice({
      userId: req.auth.userId,

      deviceId,
    });

    // Record state transition only.
    if (!result.alreadyUntrusted) {
      await auditService.recordSafely({
        ...getAuditContext(req),

        deviceId,

        eventType: SECURITY_EVENTS.DEVICE_UNTRUSTED,

        severity: SECURITY_SEVERITY.INFO,
      });
    }

    return res.status(200).json({
      success: true,

      data: {
        message: result.alreadyUntrusted
          ? "Device is already untrusted."
          : "Device trust removed successfully.",

        deviceId,

        alreadyUntrusted: result.alreadyUntrusted,
      },
    });
  } catch (error) {
    return next(error);
  }
};

// REVOKE DEVICE

const revokeDevice = async (req, res, next) => {
  try {
    disableCaching(res);

    const deviceId = securityValidation.requireDeviceId(req.params.deviceId);

    const result = await deviceService.revokeDevice({
      userId: req.auth.userId,

      deviceId,

      reason: "USER_REVOKED_DEVICE",
    });

    if (!result.alreadyRevoked) {
      await auditService.recordSafely({
        ...getAuditContext(req),

        deviceId,

        eventType: SECURITY_EVENTS.DEVICE_REVOKED,

        severity: SECURITY_SEVERITY.WARNING,

        metadata: {
          revokedSessionCount: result.revokedSessionCount,
        },
      });
    }

    return res.status(200).json({
      success: true,

      data: {
        message: result.alreadyRevoked
          ? "Device is already revoked."
          : "Device revoked successfully.",

        deviceId,

        alreadyRevoked: result.alreadyRevoked,

        revokedSessionCount: result.revokedSessionCount,
      },
    });
  } catch (error) {
    return next(error);
  }
};

// AUDIT EVENTS

const getAuditEvents = async (req, res, next) => {
  try {
    disableCaching(res);

    const limit = securityValidation.normalizeAuditLimit(req.query?.limit);

    const events = await auditService.getUserEvents({
      userId: req.auth.userId,

      limit,
    });

    return res.status(200).json({
      success: true,

      data: {
        count: events.length,

        events,
      },
    });
  } catch (error) {
    return next(error);
  }
};

// MFA STATUS

const getMfaStatus = async (req, res, next) => {
  try {
    disableCaching(res);

    const status = await mfaService.getStatus({
      userId: req.auth.userId,
    });

    return res.status(200).json({
      success: true,

      data: status,
    });
  } catch (error) {
    return next(error);
  }
};

// START MFA SETUP
//
// Response contains the raw TOTP setup secret.
//
// It must never be cached.

const setupTotp = async (req, res, next) => {
  try {
    disableCaching(res);

    const result = await mfaService.setupTotp({
      userId: req.auth.userId,

      email: req.user.email,
    });

    await auditService.recordSafely({
      ...getAuditContext(req),

      eventType: SECURITY_EVENTS.MFA_SETUP_STARTED,

      severity: SECURITY_SEVERITY.INFO,
    });

    return res.status(200).json({
      success: true,

      data: result,
    });
  } catch (error) {
    return next(error);
  }
};

// VERIFY INITIAL MFA SETUP

const verifyTotpSetup = async (req, res, next) => {
  try {
    disableCaching(res);

    const code = securityValidation.requireMfaCode(req.body?.code);

    const result = await mfaService.verifySetup({
      userId: req.auth.userId,

      code,
    });

    // Only log MFA_ENABLED when this request actually
    // changed the credential from disabled → enabled.
    if (!result.alreadyEnabled) {
      await auditService.recordSafely({
        ...getAuditContext(req),

        eventType: SECURITY_EVENTS.MFA_ENABLED,

        severity: SECURITY_SEVERITY.INFO,
      });
    }

    return res.status(200).json({
      success: true,

      data: result,
    });
  } catch (error) {
    await recordMfaFailureSafely(req, "VERIFY_SETUP", error);

    return next(error);
  }
};

// VERIFY ACTIVE MFA

const verifyMfa = async (req, res, next) => {
  try {
    disableCaching(res);

    const code = securityValidation.requireMfaCode(req.body?.code);

    const result = await mfaService.verify({
      userId: req.auth.userId,

      code,
    });

    if (!result.valid) {
      const error = new Error("Invalid MFA code.");

      error.statusCode = 401;

      error.code = "INVALID_MFA_CODE";

      throw error;
    }

    return res.status(200).json({
      success: true,

      data: {
        valid: true,
      },
    });
  } catch (error) {
    await recordMfaFailureSafely(req, "VERIFY", error);

    return next(error);
  }
};

// DISABLE MFA
//
// Requires an active valid MFA code.
//
// Failed MFA authentication is also audited because
// disabling MFA is a high-impact security action.

const disableTotp = async (req, res, next) => {
  try {
    disableCaching(res);

    const code = securityValidation.requireMfaCode(req.body?.code);

    const result = await mfaService.disable({
      userId: req.auth.userId,

      code,
    });

    await auditService.recordSafely({
      ...getAuditContext(req),

      eventType: SECURITY_EVENTS.MFA_DISABLED,

      severity: SECURITY_SEVERITY.WARNING,
    });

    return res.status(200).json({
      success: true,

      data: result,
    });
  } catch (error) {
    await recordMfaFailureSafely(req, "DISABLE", error);

    return next(error);
  }
};

// EXPORT

const securityController = {
  getDevices,

  trustDevice,
  untrustDevice,
  revokeDevice,

  getAuditEvents,

  getMfaStatus,

  setupTotp,

  verifyTotpSetup,

  verifyMfa,

  disableTotp,
};

export default securityController;
