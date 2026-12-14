import authService from "./auth.service.js";

import securityValidation from "../../security/security.validation.js";

// HELPERS

const getIpAddress = (req) => {
  return req.ip ?? req.socket?.remoteAddress ?? null;
};

const getUserAgent = (req) => {
  const value = req.headers?.["user-agent"];

  return value ? String(value) : null;
};

const disableCaching = (res) => {
  res.set("Cache-Control", "no-store");
  res.set("Pragma", "no-cache");
};

// DEVELOPMENT LOGIN
//
// Development-only authentication bootstrap.
//
// Request may contain:
//
// {
//   "deviceKey": "...",
//   "deviceName": "...",
//   "deviceType": "...",
//   "browser": "...",
//   "os": "...",
//   "location": {
//      "latitude": ...,
//      "longitude": ...,
//      "countryCode": "ZA",
//      "region": "...",
//      "city": "..."
//   },
//   "mfaCode": "123456"
// }
//
// location and mfaCode are optional.

export const createDevelopmentSession = async (req, res, next) => {
  try {
    const body = req.body ?? {};

    // ==================================================
    // DEVICE + LOCATION VALIDATION
    // ==================================================

    const { deviceKey, deviceName, deviceType, browser, os, location } =
      securityValidation.normalizeDeviceMetadata(body);

    // ==================================================
    // OPTIONAL MFA CODE
    // ==================================================

    let mfaCode = null;

    if (
      body.mfaCode !== undefined &&
      body.mfaCode !== null &&
      String(body.mfaCode).trim() !== ""
    ) {
      mfaCode = securityValidation.requireMfaCode(body.mfaCode);
    }

    // ==================================================
    // AUTH SERVICE
    // ==================================================

    const result = await authService.createDevelopmentSession({
      ipAddress: getIpAddress(req),

      userAgent: getUserAgent(req),

      deviceKey,

      deviceName,
      deviceType,
      browser,
      os,

      location,

      mfaCode,
    });

    disableCaching(res);

    return res.status(201).json({
      success: true,

      data: result,
    });
  } catch (error) {
    return next(error);
  }
};

// REFRESH

export const refreshSession = async (req, res, next) => {
  try {
    const refreshToken = req.body?.refreshToken;

    const result = await authService.refreshSession({
      refreshToken,
    });

    disableCaching(res);

    return res.status(200).json({
      success: true,

      data: result,
    });
  } catch (error) {
    return next(error);
  }
};

// CURRENT USER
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

export const getCurrentUser = async (req, res, next) => {
  try {
    const result = await authService.getCurrentUser({
      userId: req.auth.userId,

      sessionId: req.auth.sessionId,

      workspaceId: req.auth.workspaceId,

      workspaceRole: req.auth.workspaceRole,
    });

    disableCaching(res);

    return res.status(200).json({
      success: true,

      data: result,
    });
  } catch (error) {
    return next(error);
  }
};

// UPDATE DISPLAY NAME
//
// PATCH /auth/me/display-name
//
// Request:
//
// {
//   "displayName": "Tito"
// }
//
// IMPORTANT:
//
// userId is derived from authenticated context.
//
// Never accept userId from the frontend.

export const updateDisplayName = async (req, res, next) => {
  try {
    const result = await authService.updateDisplayName({
      userId: req.auth.userId,

      displayName: req.body?.displayName,
    });

    disableCaching(res);

    return res.status(200).json({
      success: true,

      message: "Display name updated successfully.",

      data: result,
    });
  } catch (error) {
    return next(error);
  }
};

// LIST SESSIONS

export const getSessions = async (req, res, next) => {
  try {
    const sessions = await authService.getSessions({
      userId: req.auth.userId,

      currentSessionId: req.auth.sessionId,
    });

    disableCaching(res);

    return res.status(200).json({
      success: true,

      data: {
        count: sessions.length,

        sessions,
      },
    });
  } catch (error) {
    return next(error);
  }
};

// LOGOUT CURRENT SESSION

export const logout = async (req, res, next) => {
  try {
    await authService.logout({
      userId: req.auth.userId,

      sessionId: req.auth.sessionId,
    });

    disableCaching(res);

    return res.status(200).json({
      success: true,

      data: {
        message: "Signed out successfully.",
      },
    });
  } catch (error) {
    return next(error);
  }
};

// LOGOUT ALL SESSIONS

export const logoutAll = async (req, res, next) => {
  try {
    const result = await authService.logoutAll({
      userId: req.auth.userId,
    });

    disableCaching(res);

    return res.status(200).json({
      success: true,

      data: {
        message: "Signed out from all sessions.",

        revokedSessionCount: result?.revokedSessionCount ?? null,
      },
    });
  } catch (error) {
    return next(error);
  }
};

// REVOKE ONE SESSION

export const revokeSession = async (req, res, next) => {
  try {
    const targetSessionId = req.params.sessionId;

    const result = await authService.revokeSession({
      userId: req.auth.userId,

      targetSessionId,
    });

    return res.status(200).json({
      success: true,

      data: {
        message: result.alreadyRevoked
          ? "Session is already revoked."
          : "Session revoked successfully.",

        sessionId: result.sessionId ?? targetSessionId,

        alreadyRevoked: result.alreadyRevoked ?? false,
      },
    });
  } catch (error) {
    return next(error);
  }
};

// EXPORT

const authController = {
  createDevelopmentSession,

  refreshSession,

  getCurrentUser,
  updateDisplayName,

  getSessions,

  logout,
  logoutAll,

  revokeSession,
};

export default authController;
