import deviceRepository from "./device.repository.js";

// ERROR HELPER

const createSecurityError = (
  message,
  { statusCode = 400, code = "SECURITY_ERROR" } = {},
) => {
  const error = new Error(message);

  error.statusCode = statusCode;
  error.code = code;

  return error;
};

// NORMALISATION

const normalizeOptionalString = (value, maxLength = 255) => {
  if (value === undefined || value === null) {
    return null;
  }

  const normalized = String(value).trim();

  if (!normalized) {
    return null;
  }

  return normalized.slice(0, maxLength);
};

const normalizeDeviceKey = (deviceKey) => {
  if (!deviceKey || typeof deviceKey !== "string") {
    throw createSecurityError("Device key is required.", {
      statusCode: 400,
      code: "DEVICE_KEY_REQUIRED",
    });
  }

  const normalized = deviceKey.trim();

  if (normalized.length < 16 || normalized.length > 200) {
    throw createSecurityError("Device key is invalid.", {
      statusCode: 400,
      code: "INVALID_DEVICE_KEY",
    });
  }

  return normalized;
};

// SAFE PREVIOUS DEVICE SNAPSHOT
//
// Used by the risk engine.
//
// deviceKey is deliberately excluded.

const toPreviousDeviceSnapshot = (device) => {
  if (!device) {
    return null;
  }

  return {
    id: device.id,

    name: device.name ?? null,

    deviceType: device.deviceType ?? null,

    browser: device.browser ?? null,

    os: device.os ?? null,

    userAgent: device.userAgent ?? null,

    lastIpAddress: device.lastIpAddress ?? null,

    firstSeenAt: device.firstSeenAt ?? null,

    lastSeenAt: device.lastSeenAt ?? null,

    trustedAt: device.trustedAt ?? null,

    revokedAt: device.revokedAt ?? null,

    revokeReason: device.revokeReason ?? null,
  };
};

// PUBLIC DEVICE SHAPE
//
// Never expose deviceKey.

const toPublicDevice = (device, { currentDeviceId = null } = {}) => {
  const now = new Date();

  const sessions = Array.isArray(device.sessions) ? device.sessions : [];

  const activeSessionCount = sessions.filter(
    (session) =>
      !session.revokedAt &&
      new Date(session.expiresAt).getTime() > now.getTime(),
  ).length;

  return {
    id: device.id,

    name: device.name,

    deviceType: device.deviceType,

    browser: device.browser,

    os: device.os,

    firstSeenAt: device.firstSeenAt,

    lastSeenAt: device.lastSeenAt,

    lastIpAddress: device.lastIpAddress,

    trusted: Boolean(device.trustedAt),

    trustedAt: device.trustedAt,

    revoked: Boolean(device.revokedAt),

    revokedAt: device.revokedAt,

    revokeReason: device.revokeReason,

    current: currentDeviceId ? device.id === currentDeviceId : false,

    activeSessionCount,
  };
};

// REQUIRE USER DEVICE

const requireUserDevice = async ({ userId, deviceId }) => {
  if (!userId || !deviceId) {
    throw createSecurityError("Device is required.", {
      statusCode: 400,
      code: "DEVICE_REQUIRED",
    });
  }

  const device = await deviceRepository.findByIdForUser({
    userId,
    deviceId,
  });

  if (!device) {
    // Do not reveal whether another user's device exists.
    throw createSecurityError("Device not found.", {
      statusCode: 404,
      code: "DEVICE_NOT_FOUND",
    });
  }

  return device;
};

// UPDATE RETURNING DEVICE

const updateReturningDevice = async ({
  userId,
  deviceKey,
  existingDevice,

  name,
  deviceType,
  browser,
  os,

  userAgent,
  ipAddress,
}) => {
  const previousDevice = toPreviousDeviceSnapshot(existingDevice);

  const device = await deviceRepository.upsertDevice({
    userId,
    deviceKey,

    // Preserve known metadata when the current client
    // does not provide a newer value.
    name: name ?? existingDevice.name,

    deviceType: deviceType ?? existingDevice.deviceType,

    browser: browser ?? existingDevice.browser,

    os: os ?? existingDevice.os,

    userAgent: userAgent ?? existingDevice.userAgent,

    ipAddress: ipAddress ?? existingDevice.lastIpAddress,
  });

  return {
    device,

    previousDevice,

    newDevice: false,
  };
};

// REGISTER OR UPDATE DEVICE
//
// New:
//   create Device
//
// Returning:
//   preserve previous security state
//   update lastSeen + current metadata
//
// Revoked:
//   reject
//
// A small unique-key race is also handled here in case
// two login requests try to register the same new device
// at nearly the same time.

const registerOrUpdateDevice = async ({
  userId,
  deviceKey,

  name = null,
  deviceType = null,
  browser = null,
  os = null,

  userAgent = null,
  ipAddress = null,
}) => {
  if (!userId) {
    throw createSecurityError("User is required.", {
      statusCode: 400,
      code: "USER_REQUIRED",
    });
  }

  const normalizedDeviceKey = normalizeDeviceKey(deviceKey);

  const normalizedName = normalizeOptionalString(name, 120);

  const normalizedDeviceType = normalizeOptionalString(deviceType, 60);

  const normalizedBrowser = normalizeOptionalString(browser, 120);

  const normalizedOs = normalizeOptionalString(os, 120);

  const normalizedUserAgent = normalizeOptionalString(userAgent, 1000);

  const normalizedIpAddress = normalizeOptionalString(ipAddress, 100);

  const existingDevice = await deviceRepository.findByUserAndDeviceKey({
    userId,

    deviceKey: normalizedDeviceKey,
  });

  // ====================================================
  // REVOKED DEVICE
  // ====================================================

  if (existingDevice?.revokedAt) {
    throw createSecurityError("This device has been revoked.", {
      statusCode: 403,
      code: "DEVICE_REVOKED",
    });
  }

  // ====================================================
  // RETURNING DEVICE
  // ====================================================

  if (existingDevice) {
    return updateReturningDevice({
      userId,

      deviceKey: normalizedDeviceKey,

      existingDevice,

      name: normalizedName,

      deviceType: normalizedDeviceType,

      browser: normalizedBrowser,

      os: normalizedOs,

      userAgent: normalizedUserAgent,

      ipAddress: normalizedIpAddress,
    });
  }

  // ====================================================
  // NEW DEVICE
  // ====================================================

  try {
    const device = await deviceRepository.createDevice({
      userId,

      deviceKey: normalizedDeviceKey,

      name: normalizedName,

      deviceType: normalizedDeviceType,

      browser: normalizedBrowser,

      os: normalizedOs,

      userAgent: normalizedUserAgent,

      ipAddress: normalizedIpAddress,
    });

    return {
      device,

      previousDevice: null,

      newDevice: true,
    };
  } catch (error) {
    // Prisma P2002 = unique constraint conflict.
    //
    // This can occur if two simultaneous login requests
    // both initially believe the device is new.
    if (error?.code !== "P2002") {
      throw error;
    }

    const racedDevice = await deviceRepository.findByUserAndDeviceKey({
      userId,

      deviceKey: normalizedDeviceKey,
    });

    if (!racedDevice) {
      throw error;
    }

    if (racedDevice.revokedAt) {
      throw createSecurityError("This device has been revoked.", {
        statusCode: 403,
        code: "DEVICE_REVOKED",
      });
    }

    return updateReturningDevice({
      userId,

      deviceKey: normalizedDeviceKey,

      existingDevice: racedDevice,

      name: normalizedName,

      deviceType: normalizedDeviceType,

      browser: normalizedBrowser,

      os: normalizedOs,

      userAgent: normalizedUserAgent,

      ipAddress: normalizedIpAddress,
    });
  }
};

// ATTACH SESSION
//
// Links an authenticated Session to the recognised Device.

const attachSession = async ({ userId, sessionId, deviceId }) => {
  if (!userId || !sessionId || !deviceId) {
    throw createSecurityError("User, session and device are required.", {
      statusCode: 400,
      code: "DEVICE_SESSION_LINK_REQUIRED",
    });
  }

  const device = await requireUserDevice({
    userId,
    deviceId,
  });

  if (device.revokedAt) {
    throw createSecurityError("This device has been revoked.", {
      statusCode: 403,
      code: "DEVICE_REVOKED",
    });
  }

  const updatedCount = await deviceRepository.attachSessionToDevice({
    userId,
    sessionId,
    deviceId,
  });

  if (updatedCount !== 1) {
    throw createSecurityError("Session could not be linked to the device.", {
      statusCode: 404,
      code: "SESSION_NOT_FOUND",
    });
  }

  return {
    success: true,

    deviceId,
    sessionId,
  };
};

// LIST DEVICES

const getUserDevices = async ({ userId, currentDeviceId = null }) => {
  if (!userId) {
    throw createSecurityError("Authentication is required.", {
      statusCode: 401,
      code: "AUTHENTICATION_REQUIRED",
    });
  }

  const devices = await deviceRepository.findDevicesByUserId(userId);

  return devices.map((device) =>
    toPublicDevice(device, {
      currentDeviceId,
    }),
  );
};

// TRUST DEVICE

const trustDevice = async ({ userId, deviceId }) => {
  const device = await requireUserDevice({
    userId,
    deviceId,
  });

  if (device.revokedAt) {
    throw createSecurityError("A revoked device cannot be trusted.", {
      statusCode: 409,
      code: "DEVICE_REVOKED",
    });
  }

  if (device.trustedAt) {
    return {
      success: true,

      alreadyTrusted: true,

      deviceId,
    };
  }

  const count = await deviceRepository.trustDevice({
    userId,
    deviceId,
  });

  if (count !== 1) {
    throw createSecurityError("Device could not be trusted.", {
      statusCode: 409,
      code: "DEVICE_TRUST_FAILED",
    });
  }

  return {
    success: true,

    alreadyTrusted: false,

    deviceId,
  };
};

// REMOVE DEVICE TRUST

const untrustDevice = async ({ userId, deviceId }) => {
  const device = await requireUserDevice({
    userId,
    deviceId,
  });

  if (!device.trustedAt) {
    return {
      success: true,

      alreadyUntrusted: true,

      deviceId,
    };
  }

  const count = await deviceRepository.untrustDevice({
    userId,
    deviceId,
  });

  if (count !== 1) {
    throw createSecurityError("Device trust could not be removed.", {
      statusCode: 409,
      code: "DEVICE_UNTRUST_FAILED",
    });
  }

  return {
    success: true,

    alreadyUntrusted: false,

    deviceId,
  };
};

// REVOKE DEVICE
//
// 1. Revoke active Sessions for this Device.
// 2. Mark Device revoked.
// 3. Remove Device trust.
//
// Because authenticate.js checks the Session against
// PostgreSQL, JWTs belonging to these sessions stop
// working immediately.
//
// We will make these two database writes transactional
// when reviewing device.repository.js next.

const revokeDevice = async ({
  userId,
  deviceId,
  reason = "DEVICE_REVOKED",
}) => {
  const device = await requireUserDevice({
    userId,
    deviceId,
  });

  if (device.revokedAt) {
    return {
      success: true,

      alreadyRevoked: true,

      deviceId,

      revokedSessionCount: 0,
    };
  }

  const result = await deviceRepository.revokeDeviceAndSessions({
    userId,
    deviceId,
    reason,
  });

  if (!result.deviceFound) {
    throw createSecurityError("Device not found.", {
      statusCode: 404,
      code: "DEVICE_NOT_FOUND",
    });
  }

  if (result.alreadyRevoked) {
    return {
      success: true,

      alreadyRevoked: true,

      deviceId,

      revokedSessionCount: 0,
    };
  }

  if (result.revokedDeviceCount !== 1) {
    throw createSecurityError("Device could not be revoked.", {
      statusCode: 409,
      code: "DEVICE_REVOCATION_FAILED",
    });
  }

  return {
    success: true,

    alreadyRevoked: false,

    deviceId,

    revokedSessionCount: result.revokedSessionCount,
  };
};

// ACTIVE SESSION COUNT

const getActiveSessionCount = async ({ userId, deviceId }) => {
  await requireUserDevice({
    userId,
    deviceId,
  });

  return deviceRepository.countActiveSessions({
    userId,
    deviceId,
  });
};

// EXPORT

const deviceService = {
  registerOrUpdateDevice,

  attachSession,

  getUserDevices,

  trustDevice,
  untrustDevice,

  revokeDevice,

  getActiveSessionCount,
};

export default deviceService;
