import prisma from "../../config/database.js";

// HELPERS

const normalizeLimit = (value, fallback = 50) => {
  const parsed = Number.parseInt(String(value ?? ""), 10);

  if (!Number.isFinite(parsed) || parsed < 1) {
    return fallback;
  }

  return Math.min(parsed, 100);
};

// AUDIT EVENT SELECT
//
// Keep reads explicit.
//
// This also makes it harder to accidentally expose a
// future internal/sensitive audit column.

const auditEventSelect = {
  id: true,

  userId: true,
  sessionId: true,
  deviceId: true,

  eventType: true,
  severity: true,

  ipAddress: true,
  userAgent: true,

  metadata: true,

  occurredAt: true,
};

// CREATE SECURITY AUDIT EVENT

const createEvent = async ({
  userId = null,
  sessionId = null,
  deviceId = null,

  eventType,
  severity = "INFO",

  ipAddress = null,
  userAgent = null,

  metadata = null,

  occurredAt = new Date(),
}) => {
  return prisma.securityAuditEvent.create({
    data: {
      userId,
      sessionId,
      deviceId,

      eventType,
      severity,

      ipAddress,
      userAgent,

      metadata,

      occurredAt,
    },

    select: auditEventSelect,
  });
};

// FIND USER AUDIT EVENTS

const findByUserId = async ({ userId, limit = 50 }) => {
  return prisma.securityAuditEvent.findMany({
    where: {
      userId,
    },

    select: auditEventSelect,

    orderBy: {
      occurredAt: "desc",
    },

    take: normalizeLimit(limit, 50),
  });
};

// FIND EVENTS BY TYPE
//
// Always scoped to the authenticated user.

const findRecentByType = async ({ userId, eventType, since, limit = 20 }) => {
  return prisma.securityAuditEvent.findMany({
    where: {
      userId,
      eventType,

      occurredAt: {
        gte: since,
      },
    },

    select: auditEventSelect,

    orderBy: {
      occurredAt: "desc",
    },

    take: normalizeLimit(limit, 20),
  });
};

// FIND EVENTS FOR SESSION
//
// SECURITY IMPORTANT:
//
// sessionId alone is not sufficient.
//
// userId must also match so a guessed Session ID cannot
// expose another user's audit history.

const findBySessionId = async ({ userId, sessionId, limit = 50 }) => {
  return prisma.securityAuditEvent.findMany({
    where: {
      userId,
      sessionId,
    },

    select: auditEventSelect,

    orderBy: {
      occurredAt: "desc",
    },

    take: normalizeLimit(limit, 50),
  });
};

// FIND EVENTS FOR DEVICE
//
// Same ownership rule as session audit lookup.

const findByDeviceId = async ({ userId, deviceId, limit = 50 }) => {
  return prisma.securityAuditEvent.findMany({
    where: {
      userId,
      deviceId,
    },

    select: auditEventSelect,

    orderBy: {
      occurredAt: "desc",
    },

    take: normalizeLimit(limit, 50),
  });
};

// COUNT EVENTS BY TYPE
//
// Used by the risk engine.
//
// Example:
// LOGIN_FAILED during the previous 24 hours.

const countByTypeSince = async ({ userId, eventType, since }) => {
  return prisma.securityAuditEvent.count({
    where: {
      userId,
      eventType,

      occurredAt: {
        gte: since,
      },
    },
  });
};

// EXPORT

const auditRepository = {
  createEvent,

  findByUserId,
  findRecentByType,

  findBySessionId,
  findByDeviceId,

  countByTypeSince,
};

export default auditRepository;
