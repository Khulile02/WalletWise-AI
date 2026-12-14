-- CreateTable
CREATE TABLE "MfaCredential" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "type" TEXT NOT NULL DEFAULT 'TOTP',
    "secretEncrypted" TEXT NOT NULL,
    "verifiedAt" TIMESTAMP(3),
    "enabledAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MfaCredential_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SecurityAuditEvent" (
    "id" TEXT NOT NULL,
    "userId" TEXT,
    "sessionId" TEXT,
    "deviceId" TEXT,
    "eventType" TEXT NOT NULL,
    "severity" TEXT NOT NULL DEFAULT 'INFO',
    "ipAddress" TEXT,
    "userAgent" TEXT,
    "metadata" JSONB,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SecurityAuditEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MfaCredential_userId_idx" ON "MfaCredential"("userId");

-- CreateIndex
CREATE INDEX "MfaCredential_userId_enabledAt_idx" ON "MfaCredential"("userId", "enabledAt");

-- CreateIndex
CREATE UNIQUE INDEX "MfaCredential_userId_type_key" ON "MfaCredential"("userId", "type");

-- CreateIndex
CREATE INDEX "SecurityAuditEvent_userId_occurredAt_idx" ON "SecurityAuditEvent"("userId", "occurredAt");

-- CreateIndex
CREATE INDEX "SecurityAuditEvent_sessionId_idx" ON "SecurityAuditEvent"("sessionId");

-- CreateIndex
CREATE INDEX "SecurityAuditEvent_deviceId_idx" ON "SecurityAuditEvent"("deviceId");

-- CreateIndex
CREATE INDEX "SecurityAuditEvent_eventType_occurredAt_idx" ON "SecurityAuditEvent"("eventType", "occurredAt");

-- AddForeignKey
ALTER TABLE "MfaCredential" ADD CONSTRAINT "MfaCredential_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
