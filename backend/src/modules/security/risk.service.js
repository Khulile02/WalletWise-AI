// SECURITY RISK SERVICE
//
// Deterministic authentication/security scoring.
//
// No AI is used to decide authentication safety.
//
// This service receives already-established security
// signals and returns:
//
// - numerical risk score
// - LOW / MEDIUM / HIGH / CRITICAL
// - reasons
// - hard-block decision
// - MFA step-up decision
// - MFA-enrollment requirement

// RISK LEVELS

export const RISK_LEVELS = {
  LOW: "LOW",
  MEDIUM: "MEDIUM",
  HIGH: "HIGH",
  CRITICAL: "CRITICAL",
};

// SIGNAL WEIGHTS

const RISK_WEIGHTS = {
  NEW_DEVICE: 30,
  UNTRUSTED_DEVICE: 15,

  IP_CHANGED: 10,

  COUNTRY_CHANGED: 25,
  REGION_CHANGED: 10,

  IMPOSSIBLE_TRAVEL: 50,

  RECENT_LOGIN_FAILURES: 20,

  // Hard-compromise indicators.
  REFRESH_TOKEN_REUSE: 100,
  REVOKED_DEVICE: 100,
};

// HELPERS

const toBoolean = (value) => {
  return value === true;
};

const clampScore = (value) => {
  const numeric = Number(value);

  if (!Number.isFinite(numeric)) {
    return 0;
  }

  return Math.min(Math.max(numeric, 0), 100);
};

const normalizeCount = (value) => {
  const numeric = Number(value);

  if (!Number.isFinite(numeric) || numeric < 0) {
    return 0;
  }

  return Math.floor(numeric);
};

// ADD SIGNAL

const addSignal = ({ reasons, code, points, message, metadata = null }) => {
  reasons.push({
    code,
    points,
    message,
    metadata,
  });

  return points;
};

// DETERMINE RISK LEVEL

const determineRiskLevel = (score) => {
  const normalized = clampScore(score);

  if (normalized >= 80) {
    return RISK_LEVELS.CRITICAL;
  }

  if (normalized >= 50) {
    return RISK_LEVELS.HIGH;
  }

  if (normalized >= 25) {
    return RISK_LEVELS.MEDIUM;
  }

  return RISK_LEVELS.LOW;
};

// LOGIN RISK

const evaluateLoginRisk = ({
  device = null,

  newDevice = false,

  ipChanged = false,

  countryChanged = false,
  regionChanged = false,

  impossibleTravel = false,

  refreshTokenReuse = false,

  recentLoginFailureCount = 0,

  mfaEnabled = false,
} = {}) => {
  let score = 0;

  const reasons = [];

  // ====================================================
  // HARD-BLOCK SIGNALS
  // ====================================================

  const revokedDevice = Boolean(device?.revokedAt);

  const detectedRefreshReuse = toBoolean(refreshTokenReuse);

  if (revokedDevice) {
    score += addSignal({
      reasons,

      code: "REVOKED_DEVICE",

      points: RISK_WEIGHTS.REVOKED_DEVICE,

      message: "The device has previously been revoked.",
    });
  }

  if (detectedRefreshReuse) {
    score += addSignal({
      reasons,

      code: "REFRESH_TOKEN_REUSE",

      points: RISK_WEIGHTS.REFRESH_TOKEN_REUSE,

      message: "A previously used refresh token was presented again.",
    });
  }

  // ====================================================
  // DEVICE SIGNALS
  // ====================================================

  const detectedNewDevice = toBoolean(newDevice);

  if (detectedNewDevice) {
    score += addSignal({
      reasons,

      code: "NEW_DEVICE",

      points: RISK_WEIGHTS.NEW_DEVICE,

      message:
        "The login is from a device WalletWise has not previously recognised.",
    });
  }

  const untrustedDevice = Boolean(
    device && !device.trustedAt && !device.revokedAt,
  );

  if (untrustedDevice) {
    score += addSignal({
      reasons,

      code: "UNTRUSTED_DEVICE",

      points: RISK_WEIGHTS.UNTRUSTED_DEVICE,

      message: "The device has not been explicitly trusted.",
    });
  }

  // ====================================================
  // NETWORK SIGNALS
  // ====================================================

  const detectedIpChange = toBoolean(ipChanged);

  if (detectedIpChange) {
    score += addSignal({
      reasons,

      code: "IP_CHANGED",

      points: RISK_WEIGHTS.IP_CHANGED,

      message: "The observed IP address changed from the previous login.",
    });
  }

  // ====================================================
  // LOCATION SIGNALS
  //
  // These are risk indicators only.
  //
  // They must never independently prove account
  // compromise.
  // ====================================================

  const detectedCountryChange = toBoolean(countryChanged);

  const detectedRegionChange = toBoolean(regionChanged);

  const detectedImpossibleTravel = toBoolean(impossibleTravel);

  if (detectedCountryChange) {
    score += addSignal({
      reasons,

      code: "COUNTRY_CHANGED",

      points: RISK_WEIGHTS.COUNTRY_CHANGED,

      message: "The login appears to originate from a different country.",
    });
  }

  if (detectedRegionChange) {
    score += addSignal({
      reasons,

      code: "REGION_CHANGED",

      points: RISK_WEIGHTS.REGION_CHANGED,

      message: "The login appears to originate from a different region.",
    });
  }

  if (detectedImpossibleTravel) {
    score += addSignal({
      reasons,

      code: "IMPOSSIBLE_TRAVEL",

      points: RISK_WEIGHTS.IMPOSSIBLE_TRAVEL,

      message:
        "The location change appears physically implausible for the elapsed time.",
    });
  }

  // ====================================================
  // LOGIN FAILURE SIGNAL
  //
  // Repeated failures contribute risk but do not by
  // themselves hard-block the login.
  // ====================================================

  const normalizedFailureCount = normalizeCount(recentLoginFailureCount);

  if (normalizedFailureCount >= 3) {
    score += addSignal({
      reasons,

      code: "RECENT_LOGIN_FAILURES",

      points: RISK_WEIGHTS.RECENT_LOGIN_FAILURES,

      message: "Multiple recent login failures were detected.",

      metadata: {
        recentLoginFailureCount: normalizedFailureCount,
      },
    });
  }

  // ====================================================
  // FINAL SCORE
  // ====================================================

  score = clampScore(score);

  const level = determineRiskLevel(score);

  // ====================================================
  // HARD BLOCK
  //
  // Only strong compromise indicators automatically
  // block authentication.
  //
  // Location/IP changes alone do not.
  // ====================================================

  const blocked = Boolean(revokedDevice || detectedRefreshReuse);

  // ====================================================
  // MFA STEP-UP
  //
  // Require MFA when:
  //
  // - new device
  // - country changed
  // - impossible travel
  // - combined score >= 35
  //
  // Blocked requests do not proceed to MFA.
  // ====================================================

  const requiresMfa =
    !blocked &&
    Boolean(
      detectedNewDevice ||
      detectedCountryChange ||
      detectedImpossibleTravel ||
      score >= 35,
    );

  const normalizedMfaEnabled = Boolean(mfaEnabled);

  // MFA is needed, but the user has not enrolled yet.
  const requiresMfaEnrollment = Boolean(requiresMfa && !normalizedMfaEnabled);

  // MFA can actually be performed now.
  const canPerformMfa = Boolean(requiresMfa && normalizedMfaEnabled);

  return {
    score,

    level,

    blocked,

    requiresMfa,

    requiresMfaEnrollment,

    canPerformMfa,

    mfaEnabled: normalizedMfaEnabled,

    reasons,
  };
};

// SENSITIVE ACTION RISK
//
// Used later for:
//
// - disabling MFA
// - changing security settings
// - changing identity details
// - sensitive financial export
// - other high-impact actions

const evaluateSensitiveActionRisk = ({
  device = null,

  currentLoginRisk = null,

  mfaRecentlyVerified = false,
} = {}) => {
  const reasons = [];

  let score = clampScore(currentLoginRisk?.score ?? 0);

  const deviceRevoked = Boolean(device?.revokedAt);

  // ====================================================
  // REVOKED DEVICE
  // ====================================================

  if (deviceRevoked) {
    score += addSignal({
      reasons,

      code: "REVOKED_DEVICE",

      points: RISK_WEIGHTS.REVOKED_DEVICE,

      message: "This device has been revoked.",
    });
  }

  // ====================================================
  // UNTRUSTED DEVICE
  // ====================================================

  if (device && !device.trustedAt && !device.revokedAt) {
    score += addSignal({
      reasons,

      code: "UNTRUSTED_DEVICE",

      points: 20,

      message:
        "The sensitive action is being performed from an untrusted device.",
    });
  }

  // ====================================================
  // MFA STEP-UP
  // ====================================================

  const hasRecentMfa = Boolean(mfaRecentlyVerified);

  if (!hasRecentMfa) {
    score += addSignal({
      reasons,

      code: "MFA_STEP_UP_REQUIRED",

      points: 30,

      message: "Recent MFA verification is required for this sensitive action.",
    });
  }

  score = clampScore(score);

  return {
    score,

    level: determineRiskLevel(score),

    blocked: deviceRevoked,

    requiresStepUp: !deviceRevoked && !hasRecentMfa,

    reasons,
  };
};

// EXPORT

const riskService = {
  evaluateLoginRisk,
  evaluateSensitiveActionRisk,
};

export default riskService;
