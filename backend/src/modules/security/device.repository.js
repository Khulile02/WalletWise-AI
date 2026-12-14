import prisma from "../../config/database.js";

// FIND DEVICE BY USER + DEVICE KEY

const findByUserAndDeviceKey = async ({ userId, deviceKey }) => {
  return prisma.device.findUnique({
    where: {
      userId_deviceKey: {
        userId,
        deviceKey,
      },
    },
  });
};

// FIND DEVICE BY ID
//
// Ownership is always enforced using userId.

const findByIdForUser = async ({ userId, deviceId }) => {
  return prisma.device.findFirst({
    where: {
      id: deviceId,
      userId,
    },
  });
};

// CREATE DEVICE

const createDevice = async ({
  userId,
  deviceKey,

  name = null,
  deviceType = null,
  browser = null,
  os = null,

  userAgent = null,
  ipAddress = null,
}) => {
  const now = new Date();

  return prisma.device.create({
    data: {
      userId,
      deviceKey,

      name,
      deviceType,
      browser,
      os,

      userAgent,

      lastIpAddress: ipAddress,

      firstSeenAt: now,

      lastSeenAt: now,
    },
  });
};

// UPSERT DEVICE
//
// Returning device:
// - update last seen
// - update IP
// - update metadata
//
// New device:
// - create it

const upsertDevice = async ({
  userId,
  deviceKey,

  name = null,
  deviceType = null,
  browser = null,
  os = null,

  userAgent = null,
  ipAddress = null,
}) => {
  const now = new Date();

  return prisma.device.upsert({
    where: {
      userId_deviceKey: {
        userId,
        deviceKey,
      },
    },

    create: {
      userId,
      deviceKey,

      name,
      deviceType,
      browser,
      os,

      userAgent,

      lastIpAddress: ipAddress,

      firstSeenAt: now,

      lastSeenAt: now,
    },

    update: {
      name,
      deviceType,
      browser,
      os,

      userAgent,

      lastIpAddress: ipAddress,

      lastSeenAt: now,
    },
  });
};

// UPDATE LAST SEEN
//
// Null metadata does not erase previously known values.

const touchDevice = async ({
  deviceId,
  ipAddress = null,
  userAgent = null,
}) => {
  const data = {
    lastSeenAt: new Date(),
  };

  if (ipAddress !== null) {
    data.lastIpAddress = ipAddress;
  }

  if (userAgent !== null) {
    data.userAgent = userAgent;
  }

  return prisma.device.update({
    where: {
      id: deviceId,
    },

    data,
  });
};

// LIST USER DEVICES

const findDevicesByUserId = async (userId) => {
  return prisma.device.findMany({
    where: {
      userId,
    },

    orderBy: {
      lastSeenAt: "desc",
    },

    include: {
      sessions: {
        select: {
          id: true,

          createdAt: true,
          lastActiveAt: true,
          expiresAt: true,

          revokedAt: true,
          revokeReason: true,

          ipAddress: true,
          userAgent: true,
        },

        orderBy: {
          lastActiveAt: "desc",
        },
      },
    },
  });
};

// TRUST DEVICE

const trustDevice = async ({ userId, deviceId }) => {
  const result = await prisma.device.updateMany({
    where: {
      id: deviceId,
      userId,

      revokedAt: null,
    },

    data: {
      trustedAt: new Date(),
    },
  });

  return result.count;
};

// REMOVE TRUST

const untrustDevice = async ({ userId, deviceId }) => {
  const result = await prisma.device.updateMany({
    where: {
      id: deviceId,
      userId,
    },

    data: {
      trustedAt: null,
    },
  });

  return result.count;
};

// REVOKE DEVICE ONLY
//
// Kept as a low-level operation.
//
// Normal user-driven device revocation should use
// revokeDeviceAndSessions() below so both changes are
// atomic.

const revokeDevice = async ({
  userId,
  deviceId,
  reason = "DEVICE_REVOKED",
  revokedAt = new Date(),
}) => {
  const result = await prisma.device.updateMany({
    where: {
      id: deviceId,
      userId,

      revokedAt: null,
    },

    data: {
      revokedAt,

      revokeReason: reason,

      trustedAt: null,
    },
  });

  return result.count;
};

// REVOKE DEVICE SESSIONS ONLY
//
// Kept for lower-level security operations.

const revokeDeviceSessions = async ({
  userId,
  deviceId,
  reason = "DEVICE_REVOKED",
  revokedAt = new Date(),
}) => {
  const result = await prisma.session.updateMany({
    where: {
      userId,
      deviceId,

      revokedAt: null,
    },

    data: {
      revokedAt,

      revokeReason: reason,
    },
  });

  return result.count;
};

// REVOKE DEVICE + SESSIONS ATOMICALLY
//
// SECURITY IMPORTANT:
//
// Either:
//
// - Device becomes revoked
// - all active Sessions are revoked
//
// OR:
//
// - neither change is committed.
//
// This prevents a partial security state.

const revokeDeviceAndSessions = async ({
  userId,
  deviceId,
  reason = "DEVICE_REVOKED",
}) => {
  const now = new Date();

  return prisma.$transaction(async (tx) => {
    // ----------------------------------------------
    // Confirm ownership inside the transaction.
    // ----------------------------------------------

    const device = await tx.device.findFirst({
      where: {
        id: deviceId,

        userId,
      },

      select: {
        id: true,
        revokedAt: true,
      },
    });

    if (!device) {
      return {
        deviceFound: false,

        alreadyRevoked: false,

        revokedDeviceCount: 0,

        revokedSessionCount: 0,
      };
    }

    if (device.revokedAt) {
      return {
        deviceFound: true,

        alreadyRevoked: true,

        revokedDeviceCount: 0,

        revokedSessionCount: 0,
      };
    }

    // ----------------------------------------------
    // Revoke currently active sessions.
    // ----------------------------------------------

    const sessionResult = await tx.session.updateMany({
      where: {
        userId,

        deviceId,

        revokedAt: null,

        expiresAt: {
          gt: now,
        },
      },

      data: {
        revokedAt: now,

        revokeReason: reason,
      },
    });

    // ----------------------------------------------
    // Revoke device.
    // ----------------------------------------------

    const deviceResult = await tx.device.updateMany({
      where: {
        id: deviceId,

        userId,

        revokedAt: null,
      },

      data: {
        revokedAt: now,

        revokeReason: reason,

        trustedAt: null,
      },
    });

    if (deviceResult.count !== 1) {
      throw new Error("Device revocation transaction failed.");
    }

    return {
      deviceFound: true,

      alreadyRevoked: false,

      revokedDeviceCount: deviceResult.count,

      revokedSessionCount: sessionResult.count,
    };
  });
};

// ATTACH SESSION TO DEVICE
//
// Session ownership is enforced by userId.
//
// device.service.js verifies Device ownership before this
// call.

const attachSessionToDevice = async ({ userId, sessionId, deviceId }) => {
  const result = await prisma.session.updateMany({
    where: {
      id: sessionId,
      userId,

      revokedAt: null,
    },

    data: {
      deviceId,
    },
  });

  return result.count;
};

// COUNT ACTIVE DEVICE SESSIONS

const countActiveSessions = async ({ userId, deviceId }) => {
  const now = new Date();

  return prisma.session.count({
    where: {
      userId,
      deviceId,

      revokedAt: null,

      expiresAt: {
        gt: now,
      },
    },
  });
};

// EXPORT

const deviceRepository = {
  findByUserAndDeviceKey,
  findByIdForUser,

  createDevice,
  upsertDevice,
  touchDevice,

  findDevicesByUserId,

  trustDevice,
  untrustDevice,

  revokeDevice,
  revokeDeviceSessions,

  // Preferred revocation path.
  revokeDeviceAndSessions,

  attachSessionToDevice,

  countActiveSessions,
};

export default deviceRepository;
