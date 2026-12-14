import authRepository from "./auth.repository.js";
import sessionService from "./session.service.js";

import deviceService from "../../security/device.service.js";
import locationService from "../../security/location.service.js";
import riskService from "../../security/risk.service.js";
import mfaService from "../../security/mfa.service.js";

import auditService, {
  SECURITY_EVENTS,
  SECURITY_SEVERITY,
} from "../../security/audit.service.js";

// CONSTANTS

const LOGIN_HISTORY_DAYS = 30;
const LOGIN_FAILURE_WINDOW_HOURS = 24;

// ERROR

const createAuthError = (
  message,
  { statusCode = 400, code = "AUTH_ERROR", metadata = null } = {},
) => {
  const error = new Error(message);

  error.statusCode = statusCode;
  error.code = code;

  if (metadata) {
    error.metadata = metadata;
  }

  return error;
};

// ENVIRONMENT

const isProduction = () => {
  return String(process.env.NODE_ENV ?? "").toLowerCase() === "production";
};

// DATE HELPERS

const daysAgo = (days) => {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000);
};

const hoursAgo = (hours) => {
  return new Date(Date.now() - hours * 60 * 60 * 1000);
};

// PREVIOUS LOGIN
//
// SecurityAuditEvent gives us a useful previous-login
// security signal without storing precise location on the
// Device record.
//
// We only inspect this user's own audit history.

const getPreviousSuccessfulLogin = async (userId) => {
  const events = await auditService.getRecentEventsByType({
    userId,

    eventType: SECURITY_EVENTS.LOGIN_SUCCESS,

    since: daysAgo(LOGIN_HISTORY_DAYS),

    limit: 1,
  });

  return events[0] ?? null;
};

// RECENT LOGIN FAILURES

const getRecentLoginFailureCount = async (userId) => {
  return auditService.countEventsSince({
    userId,

    eventType: SECURITY_EVENTS.LOGIN_FAILED,

    since: hoursAgo(LOGIN_FAILURE_WINDOW_HOURS),
  });
};

// DEVELOPMENT SESSION
//
// Development-only authentication bootstrap.
//
// Production authentication will later start from a
// verified managed identity.
//
// Security flow:
//
// existing identity
//      ↓
// recognise device
//      ↓
// compare prior login/IP/location
//      ↓
// deterministic risk score
//      ↓
// MFA step-up when configured + required
//      ↓
// create Session
//      ↓
// link Session → Device
//      ↓
// security audit

const createDevelopmentSession = async ({
  ipAddress = null,
  userAgent = null,

  deviceKey,
  deviceName = null,
  deviceType = null,
  browser = null,
  os = null,

  location = null,

  mfaCode = null,
} = {}) => {
  if (isProduction()) {
    throw createAuthError("Development authentication is not available.", {
      statusCode: 404,
      code: "DEV_AUTH_DISABLED",
    });
  }

  const email = String(process.env.DEV_AUTH_EMAIL ?? "")
    .trim()
    .toLowerCase();

  if (!email) {
    throw createAuthError("DEV_AUTH_EMAIL is not configured.", {
      statusCode: 503,
      code: "DEV_AUTH_NOT_CONFIGURED",
    });
  }

  let user = null;
  let device = null;
  let newDevice = false;
  let risk = null;

  let normalizedLocation = null;

  let sessionResult = null;

  try {
    // ==================================================
    // USER
    // ==================================================

    user = await authRepository.findUserByEmail(email);

    if (!user) {
      throw createAuthError("The configured development user does not exist.", {
        statusCode: 404,
        code: "DEV_USER_NOT_FOUND",
      });
    }

    if (!Array.isArray(user.memberships) || user.memberships.length === 0) {
      throw createAuthError(
        "The configured development user has no workspace membership.",
        {
          statusCode: 403,
          code: "DEV_USER_HAS_NO_WORKSPACE",
        },
      );
    }

    // ==================================================
    // PREVIOUS LOGIN SECURITY CONTEXT
    // ==================================================

    const previousLogin = await getPreviousSuccessfulLogin(user.id);

    const previousLocation = previousLogin?.metadata?.location ?? null;

    const previousIpAddress = previousLogin?.ipAddress ?? null;

    // ==================================================
    // CURRENT LOCATION
    //
    // Location is optional and is only a risk signal.
    // ==================================================

    normalizedLocation = location
      ? locationService.normalizeLocation(location)
      : null;

    const travel = locationService.evaluateTravel({
      previousLocation,

      currentLocation: normalizedLocation,
    });

    // ==================================================
    // DEVICE
    // ==================================================

    const deviceResult = await deviceService.registerOrUpdateDevice({
      userId: user.id,

      deviceKey,

      name: deviceName,

      deviceType,
      browser,
      os,

      userAgent,
      ipAddress,
    });

    device = deviceResult.device;

    newDevice = deviceResult.newDevice;

    // ==================================================
    // LOGIN FAILURE HISTORY
    // ==================================================

    const recentLoginFailureCount = await getRecentLoginFailureCount(user.id);

    // ==================================================
    // MFA STATUS
    // ==================================================

    const mfaStatus = await mfaService.getStatus({
      userId: user.id,
    });

    // ==================================================
    // NETWORK SIGNAL
    // ==================================================

    const ipChanged = Boolean(
      previousIpAddress && ipAddress && previousIpAddress !== ipAddress,
    );

    // ==================================================
    // RISK
    // ==================================================

    risk = riskService.evaluateLoginRisk({
      device,

      newDevice,

      ipChanged,

      countryChanged: travel.countryChanged,

      regionChanged: travel.regionChanged,

      impossibleTravel: travel.impossibleTravel,

      refreshTokenReuse: false,

      recentLoginFailureCount,

      mfaEnabled: mfaStatus.enabled,
    });

    // ==================================================
    // HIGH-RISK AUDIT
    // ==================================================

    if (risk.level === "HIGH" || risk.level === "CRITICAL") {
      await auditService.recordSafely({
        userId: user.id,

        deviceId: device.id,

        eventType: SECURITY_EVENTS.HIGH_RISK_LOGIN,

        severity:
          risk.level === "CRITICAL"
            ? SECURITY_SEVERITY.CRITICAL
            : SECURITY_SEVERITY.HIGH,

        ipAddress,
        userAgent,

        metadata: {
          risk,

          location: locationService.toAuditLocation(normalizedLocation),

          travel,
        },
      });
    }

    // ==================================================
    // HARD BLOCK
    // ==================================================

    if (risk.blocked) {
      throw createAuthError("This login was blocked for security reasons.", {
        statusCode: 403,
        code: "LOGIN_BLOCKED",

        metadata: {
          risk,
        },
      });
    }

    // ==================================================
    // MFA STEP-UP
    //
    // If the risk engine requires MFA and MFA is already
    // enabled, the correct TOTP must be supplied before
    // the session is created.
    //
    // Development sessions remain usable when MFA is not
    // configured yet. The response will tell us that MFA
    // enrollment is recommended.
    // ==================================================

    let mfaVerified = false;

    if (risk.requiresMfa && mfaStatus.enabled) {
      if (!mfaCode) {
        throw createAuthError("Multi-factor authentication is required.", {
          statusCode: 401,
          code: "MFA_REQUIRED",

          metadata: {
            risk,
          },
        });
      }

      const verification = await mfaService.verify({
        userId: user.id,

        code: mfaCode,
      });

      if (!verification.valid) {
        await auditService.recordSafely({
          userId: user.id,

          deviceId: device.id,

          eventType: SECURITY_EVENTS.MFA_FAILED,

          severity: SECURITY_SEVERITY.WARNING,

          ipAddress,
          userAgent,

          metadata: {
            action: "LOGIN_STEP_UP",
          },
        });

        throw createAuthError("Invalid MFA code.", {
          statusCode: 401,
          code: "INVALID_MFA_CODE",
        });
      }

      mfaVerified = true;
    }

    // ==================================================
    // CREATE SESSION
    // ==================================================

    sessionResult = await sessionService.createSession({
      userId: user.id,

      ipAddress,
      userAgent,
    });

    // ==================================================
    // LINK SESSION → DEVICE
    // ==================================================

    await deviceService.attachSession({
      userId: user.id,

      sessionId: sessionResult.session.id,

      deviceId: device.id,
    });

    // ==================================================
    // DEVICE AUDIT
    // ==================================================

    await auditService.recordSafely({
      userId: user.id,

      sessionId: sessionResult.session.id,

      deviceId: device.id,

      eventType: newDevice
        ? SECURITY_EVENTS.DEVICE_REGISTERED
        : SECURITY_EVENTS.DEVICE_RECOGNISED,

      severity: SECURITY_SEVERITY.INFO,

      ipAddress,
      userAgent,

      metadata: {
        deviceType: device.deviceType,

        browser: device.browser,

        os: device.os,
      },
    });

    // ==================================================
    // SESSION CREATED AUDIT
    // ==================================================

    await auditService.recordSafely({
      userId: user.id,

      sessionId: sessionResult.session.id,

      deviceId: device.id,

      eventType: SECURITY_EVENTS.SESSION_CREATED,

      severity: SECURITY_SEVERITY.INFO,

      ipAddress,
      userAgent,
    });

    // ==================================================
    // LOGIN SUCCESS AUDIT
    //
    // Never include tokens or MFA codes.
    // ==================================================

    await auditService.recordSafely({
      userId: user.id,

      sessionId: sessionResult.session.id,

      deviceId: device.id,

      eventType: SECURITY_EVENTS.LOGIN_SUCCESS,

      severity: SECURITY_SEVERITY.INFO,

      ipAddress,
      userAgent,

      metadata: {
        newDevice,

        risk,

        mfa: {
          enabled: mfaStatus.enabled,

          required: risk.requiresMfa,

          verified: mfaVerified,
        },

        location: locationService.toAuditLocation(normalizedLocation),

        travel,
      },
    });

    // ==================================================
    // RESPONSE
    //
    // deviceKey, MFA code, encryption secrets and audit
    // internals are deliberately not returned.
    // ==================================================

    return {
      ...sessionResult,

      session: {
        ...sessionResult.session,

        deviceId: device.id,
      },

      device: {
        id: device.id,

        name: device.name,

        deviceType: device.deviceType,

        browser: device.browser,

        os: device.os,

        firstSeenAt: device.firstSeenAt,

        lastSeenAt: device.lastSeenAt,

        trusted: Boolean(device.trustedAt),

        revoked: Boolean(device.revokedAt),

        newDevice,
      },

      security: {
        risk,

        mfa: {
          enabled: mfaStatus.enabled,

          required: risk.requiresMfa,

          verified: mfaVerified,

          enrollmentRecommended: Boolean(
            risk.requiresMfa && !mfaStatus.enabled,
          ),
        },
      },
    };
  } catch (error) {
    // ==================================================
    // CLEAN UP PARTIAL SESSION
    // ==================================================

    if (sessionResult?.session?.id) {
      try {
        await sessionService.logoutSession({
          userId: user?.id,

          sessionId: sessionResult.session.id,
        });
      } catch {
        // Preserve original error.
      }
    }

    // ==================================================
    // LOGIN FAILURE AUDIT
    //
    // Never log MFA codes or token values.
    // ==================================================

    await auditService.recordSafely({
      userId: user?.id ?? null,

      deviceId: device?.id ?? null,

      eventType: SECURITY_EVENTS.LOGIN_FAILED,

      severity:
        error?.code === "LOGIN_BLOCKED"
          ? SECURITY_SEVERITY.HIGH
          : SECURITY_SEVERITY.WARNING,

      ipAddress,
      userAgent,

      metadata: {
        code: error?.code ?? "AUTH_ERROR",

        risk: risk ?? null,

        location: locationService.toAuditLocation(normalizedLocation),
      },
    });

    throw error;
  }
};

// REFRESH

const refreshSession = async ({ refreshToken }) => {
  if (!refreshToken || typeof refreshToken !== "string") {
    throw createAuthError("Refresh token is required.", {
      statusCode: 401,
      code: "REFRESH_TOKEN_REQUIRED",
    });
  }

  try {
    const result = await sessionService.refreshSession({
      refreshToken,
    });

    await auditService.recordSafely({
      userId: result.user?.id ?? result.session?.userId ?? null,

      sessionId: result.session?.id ?? null,

      deviceId: result.session?.deviceId ?? null,

      eventType: SECURITY_EVENTS.TOKEN_REFRESHED,

      severity: SECURITY_SEVERITY.INFO,

      ipAddress: result.session?.ipAddress ?? null,

      userAgent: result.session?.userAgent ?? null,
    });

    return result;
  } catch (error) {
    if (error?.code === "REFRESH_TOKEN_REUSE_DETECTED") {
      await auditService.recordSafely({
        eventType: SECURITY_EVENTS.REFRESH_TOKEN_REUSE,

        severity: SECURITY_SEVERITY.CRITICAL,

        metadata: {
          code: error.code,
        },
      });
    }

    throw error;
  }
};

// CURRENT USER

const getCurrentUser = async ({
  userId,
  sessionId,
  workspaceId,
  workspaceRole,
}) => {
  if (!userId || !sessionId) {
    throw createAuthError("Authentication is required.", {
      statusCode: 401,
      code: "AUTHENTICATION_REQUIRED",
    });
  }

  const user = await authRepository.findUserById(userId);

  if (!user) {
    throw createAuthError("Authenticated user no longer exists.", {
      statusCode: 401,
      code: "USER_NOT_FOUND",
    });
  }

  return {
    user: {
      id: user.id,

      email: user.email,

      displayName: user.displayName ?? null,
    },

    session: {
      id: sessionId,
    },

    workspace: workspaceId
      ? {
          id: workspaceId,

          role: workspaceRole ?? null,
        }
      : null,

    memberships: (user.memberships ?? []).map((membership) => ({
      workspaceId: membership.workspaceId,

      role: membership.role,

      workspace: membership.workspace
        ? {
            id: membership.workspace.id,

            name: membership.workspace.name,
          }
        : null,
    })),
  };
};

// UPDATE DISPLAY NAME
//
// Profile information belongs to the authenticated User.
//
// This does not modify Workspace or financial data.

const updateDisplayName = async ({ userId, displayName }) => {
  if (!userId) {
    throw createAuthError("Authentication is required.", {
      statusCode: 401,
      code: "AUTHENTICATION_REQUIRED",
    });
  }

  const normalizedDisplayName = String(displayName ?? "").trim();

  if (!normalizedDisplayName) {
    throw createAuthError("Display name is required.", {
      statusCode: 422,
      code: "DISPLAY_NAME_REQUIRED",
    });
  }

  if (normalizedDisplayName.length > 80) {
    throw createAuthError("Display name must be 80 characters or fewer.", {
      statusCode: 422,
      code: "DISPLAY_NAME_TOO_LONG",
    });
  }

  const existingUser = await authRepository.findUserById(userId);

  if (!existingUser) {
    throw createAuthError("Authenticated user no longer exists.", {
      statusCode: 401,
      code: "USER_NOT_FOUND",
    });
  }

  const updatedUser = await authRepository.updateUserDisplayName({
    userId,

    displayName: normalizedDisplayName,
  });

  return {
    user: {
      id: updatedUser.id,

      email: updatedUser.email,

      displayName: updatedUser.displayName ?? null,

      updatedAt: updatedUser.updatedAt,
    },
  };
};

// LIST SESSIONS

const getSessions = async ({ userId, currentSessionId = null }) => {
  const sessions = await sessionService.getUserSessions({
    userId,
  });

  return sessions.map((session) => ({
    ...session,

    current: currentSessionId ? session.id === currentSessionId : false,
  }));
};

// LOGOUT CURRENT SESSION

const logout = async ({ userId, sessionId }) => {
  const session = await authRepository.findSessionById(sessionId);

  const result = await sessionService.logoutSession({
    userId,
    sessionId,
  });

  await auditService.recordSafely({
    userId,

    sessionId,

    deviceId: session?.deviceId ?? null,

    eventType: SECURITY_EVENTS.LOGOUT,

    severity: SECURITY_SEVERITY.INFO,

    ipAddress: session?.ipAddress ?? null,

    userAgent: session?.userAgent ?? null,
  });

  await auditService.recordSafely({
    userId,

    sessionId,

    deviceId: session?.deviceId ?? null,

    eventType: SECURITY_EVENTS.SESSION_REVOKED,

    severity: SECURITY_SEVERITY.INFO,

    metadata: {
      reason: "LOGOUT",
    },
  });

  return result;
};

// LOGOUT ALL

const logoutAll = async ({ userId }) => {
  const result = await sessionService.logoutAllSessions({
    userId,
  });

  await auditService.recordSafely({
    userId,

    eventType: SECURITY_EVENTS.LOGOUT_ALL,

    severity: SECURITY_SEVERITY.INFO,

    metadata: {
      revokedSessionCount: result?.revokedSessionCount ?? null,
    },
  });

  return result;
};

// REVOKE ONE SESSION

const revokeSession = async ({ userId, targetSessionId }) => {
  if (!userId || !targetSessionId) {
    throw createAuthError("Session is required.", {
      statusCode: 400,
      code: "SESSION_REQUIRED",
    });
  }

  const sessions = await sessionService.getUserSessions({
    userId,
  });

  const target = sessions.find((session) => session.id === targetSessionId);

  if (!target) {
    throw createAuthError("Session not found.", {
      statusCode: 404,
      code: "SESSION_NOT_FOUND",
    });
  }

  if (target.revokedAt) {
    return {
      success: true,

      sessionId: targetSessionId,

      alreadyRevoked: true,
    };
  }

  const result = await sessionService.logoutSession({
    userId,

    sessionId: targetSessionId,
  });

  await auditService.recordSafely({
    userId,

    sessionId: targetSessionId,

    deviceId: target.deviceId ?? null,

    eventType: SECURITY_EVENTS.SESSION_REVOKED,

    severity: SECURITY_SEVERITY.WARNING,

    metadata: {
      reason: "USER_REVOKED_SESSION",
    },
  });

  return result;
};

// EXPORT

const authService = {
  createDevelopmentSession,

  refreshSession,

  getCurrentUser,

  updateDisplayName,

  getSessions,

  logout,

  logoutAll,

  revokeSession,
};

export default authService;
