// SECURITY VALIDATION
//
// Deterministic API-boundary validation for:
//
// - device IDs
// - device keys
// - device metadata
// - MFA codes
// - audit limits
// - optional coarse location
//
// These helpers throw errors compatible with the
// WalletWise error middleware.

// UUID
//
// WalletWise currently uses standard UUID identifiers.

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

// ERROR

const createValidationError = (
  message,
  { code = "VALIDATION_ERROR", statusCode = 400 } = {},
) => {
  const error = new Error(message);

  error.statusCode = statusCode;

  error.code = code;

  return error;
};

// DEVICE ID

const requireDeviceId = (value) => {
  const deviceId = String(value ?? "").trim();

  if (!UUID_PATTERN.test(deviceId)) {
    throw createValidationError("A valid device ID is required.", {
      code: "INVALID_DEVICE_ID",
    });
  }

  return deviceId;
};

// DEVICE KEY
//
// WalletWise-generated browser/device identifier.
//
// It is NOT:
// - a MAC address
// - a hardware serial number
// - proof of identity

const requireDeviceKey = (value) => {
  if (typeof value !== "string") {
    throw createValidationError("Device key is required.", {
      code: "DEVICE_KEY_REQUIRED",
    });
  }

  const deviceKey = value.trim();

  if (!deviceKey) {
    throw createValidationError("Device key is required.", {
      code: "DEVICE_KEY_REQUIRED",
    });
  }

  if (deviceKey.length < 16 || deviceKey.length > 200) {
    throw createValidationError("Device key is invalid.", {
      code: "INVALID_DEVICE_KEY",
    });
  }

  return deviceKey;
};

// MFA CODE

const requireMfaCode = (value) => {
  const code = String(value ?? "").trim();

  if (!/^\d{6}$/.test(code)) {
    throw createValidationError("A valid 6-digit MFA code is required.", {
      code: "INVALID_MFA_CODE_FORMAT",
    });
  }

  return code;
};

// AUDIT LIMIT

const normalizeAuditLimit = (value) => {
  if (value === undefined || value === null || value === "") {
    return 50;
  }

  const limit = Number(value);

  if (!Number.isInteger(limit) || limit < 1) {
    throw createValidationError("Audit limit must be a positive integer.", {
      code: "INVALID_AUDIT_LIMIT",
    });
  }

  return Math.min(limit, 100);
};

// OPTIONAL STRING
//
// Objects/arrays are rejected rather than becoming:
// "[object Object]"

const normalizeOptionalString = (
  value,
  { maxLength = 255, fieldName = "Value" } = {},
) => {
  if (value === undefined || value === null) {
    return null;
  }

  if (
    typeof value === "object" ||
    typeof value === "function" ||
    typeof value === "symbol"
  ) {
    throw createValidationError(`${fieldName} must be a string.`, {
      code: "INVALID_STRING_VALUE",
    });
  }

  const normalized = String(value).trim();

  if (!normalized) {
    return null;
  }

  if (normalized.length > maxLength) {
    return normalized.slice(0, maxLength);
  }

  return normalized;
};

// LATITUDE

const normalizeLatitude = (value) => {
  if (value === undefined || value === null || value === "") {
    return null;
  }

  const latitude = Number(value);

  if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90) {
    throw createValidationError("Latitude must be between -90 and 90.", {
      code: "INVALID_LATITUDE",
    });
  }

  return latitude;
};

// LONGITUDE

const normalizeLongitude = (value) => {
  if (value === undefined || value === null || value === "") {
    return null;
  }

  const longitude = Number(value);

  if (!Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
    throw createValidationError("Longitude must be between -180 and 180.", {
      code: "INVALID_LONGITUDE",
    });
  }

  return longitude;
};

// COUNTRY CODE
//
// ISO-style 2-letter format.
//
// This validates shape only.

const normalizeCountryCode = (value) => {
  if (value === undefined || value === null || value === "") {
    return null;
  }

  if (typeof value !== "string") {
    throw createValidationError("Country code must be a valid 2-letter code.", {
      code: "INVALID_COUNTRY_CODE",
    });
  }

  const countryCode = value.trim().toUpperCase();

  if (!/^[A-Z]{2}$/.test(countryCode)) {
    throw createValidationError("Country code must be a valid 2-letter code.", {
      code: "INVALID_COUNTRY_CODE",
    });
  }

  return countryCode;
};

// LOCATION
//
// Location is optional.
//
// SECURITY IMPORTANT:
//
// capturedAt supplied by the client is deliberately
// ignored.
//
// location.service.js assigns trusted SERVER time.
//
// This prevents a client from manipulating impossible-
// travel calculations by forging timestamps.

const normalizeLocation = (value) => {
  if (value === undefined || value === null) {
    return null;
  }

  if (typeof value !== "object" || Array.isArray(value)) {
    throw createValidationError("Location must be an object.", {
      code: "INVALID_LOCATION",
    });
  }

  const latitude = normalizeLatitude(value.latitude);

  const longitude = normalizeLongitude(value.longitude);

  // ====================================================
  // COORDINATE PAIR
  // ====================================================

  if (
    (latitude === null && longitude !== null) ||
    (latitude !== null && longitude === null)
  ) {
    throw createValidationError(
      "Latitude and longitude must be supplied together.",
      {
        code: "INCOMPLETE_LOCATION_COORDINATES",
      },
    );
  }

  const countryCode = normalizeCountryCode(value.countryCode);

  const region = normalizeOptionalString(value.region, {
    maxLength: 100,
    fieldName: "Location region",
  });

  const city = normalizeOptionalString(value.city, {
    maxLength: 100,
    fieldName: "Location city",
  });

  const source = normalizeOptionalString(value.source, {
    maxLength: 50,
    fieldName: "Location source",
  });

  const hasLocationData =
    latitude !== null ||
    longitude !== null ||
    countryCode !== null ||
    region !== null ||
    city !== null;

  if (!hasLocationData) {
    return null;
  }

  // Do NOT include capturedAt.
  //
  // location.service.js assigns server time.
  return {
    latitude,
    longitude,

    countryCode,
    region,
    city,

    source,
  };
};

// DEVICE METADATA

const normalizeDeviceMetadata = (body = {}) => {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw createValidationError("Request body must be an object.", {
      code: "INVALID_REQUEST_BODY",
    });
  }

  return {
    deviceKey: requireDeviceKey(body.deviceKey),

    deviceName: normalizeOptionalString(body.deviceName, {
      maxLength: 120,
      fieldName: "Device name",
    }),

    deviceType: normalizeOptionalString(body.deviceType, {
      maxLength: 60,
      fieldName: "Device type",
    }),

    browser: normalizeOptionalString(body.browser, {
      maxLength: 120,
      fieldName: "Browser",
    }),

    os: normalizeOptionalString(body.os, {
      maxLength: 120,
      fieldName: "Operating system",
    }),

    location: normalizeLocation(body.location),
  };
};

// EXPORT

const securityValidation = {
  requireDeviceId,
  requireDeviceKey,

  requireMfaCode,

  normalizeAuditLimit,

  normalizeOptionalString,

  normalizeLatitude,
  normalizeLongitude,
  normalizeCountryCode,

  normalizeLocation,

  normalizeDeviceMetadata,
};

export default securityValidation;
