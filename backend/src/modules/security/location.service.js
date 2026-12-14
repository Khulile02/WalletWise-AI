// LOCATION SERVICE
//
// Location is a SECURITY SIGNAL only.
//
// It must never be treated as proof of identity.
//
// WalletWise stores/uses coarse location because exact
// GPS precision is unnecessary for authentication risk.
//
// SECURITY IMPORTANT:
//
// Client-supplied timestamps are NOT trusted for risk
// calculations.
//
// normalizeLocation() assigns the server's current time.
// Historical timestamps are trusted only when reading
// previously stored WalletWise audit data.

const EARTH_RADIUS_KM = 6371;

const LOCATION_COORDINATE_DECIMALS = 2;

// ERROR

const createLocationError = (
  message,
  { statusCode = 400, code = "LOCATION_ERROR" } = {},
) => {
  const error = new Error(message);

  error.statusCode = statusCode;
  error.code = code;

  return error;
};

// FINITE NUMBER

const toFiniteNumber = (value) => {
  if (value === null || value === undefined || value === "") {
    return null;
  }

  const number = Number(value);

  return Number.isFinite(number) ? number : null;
};

// COARSEN COORDINATE
//
// Two decimal places is approximately kilometre-level
// precision in many locations.
//
// That is enough for authentication-risk analysis.

const coarsenCoordinate = (value, decimals = LOCATION_COORDINATE_DECIMALS) => {
  const number = toFiniteNumber(value);

  if (number === null) {
    return null;
  }

  const multiplier = 10 ** decimals;

  return Math.round(number * multiplier) / multiplier;
};

// COUNTRY CODE

const normalizeCountryCode = (value) => {
  if (value === null || value === undefined || value === "") {
    return null;
  }

  const normalized = String(value).trim().toUpperCase();

  if (!/^[A-Z]{2}$/.test(normalized)) {
    throw createLocationError("Country code must be a valid 2-letter code.", {
      code: "INVALID_COUNTRY_CODE",
    });
  }

  return normalized;
};

// OPTIONAL STRING

const normalizeOptionalString = (value, maxLength = 100) => {
  if (value === null || value === undefined) {
    return null;
  }

  const normalized = String(value).trim();

  if (!normalized) {
    return null;
  }

  return normalized.slice(0, maxLength);
};

// STORED TIMESTAMP
//
// Used only for timestamps already persisted by
// WalletWise.
//
// Raw browser timestamps must not reach this path.

const normalizeStoredTimestamp = (value) => {
  if (!value) {
    return null;
  }

  const date =
    value instanceof Date ? new Date(value.getTime()) : new Date(value);

  if (Number.isNaN(date.getTime())) {
    return null;
  }

  return date;
};

// NORMALIZE LOCATION
//
// Default behavior:
//
// capturedAt = SERVER TIME
//
// Any capturedAt supplied by the client is ignored for
// security calculations.
//
// trustCapturedAt=true is reserved for location records
// that WalletWise previously stored itself.

const normalizeLocation = (
  location,
  { trustCapturedAt = false, now = new Date() } = {},
) => {
  if (!location) {
    return null;
  }

  if (typeof location !== "object" || Array.isArray(location)) {
    throw createLocationError("Location must be an object.", {
      code: "INVALID_LOCATION",
    });
  }

  const latitude = toFiniteNumber(location.latitude);

  const longitude = toFiniteNumber(location.longitude);

  // ====================================================
  // COORDINATE PAIR
  //
  // Latitude and longitude must appear together.
  // ====================================================

  const hasLatitude = latitude !== null;

  const hasLongitude = longitude !== null;

  if (hasLatitude !== hasLongitude) {
    throw createLocationError(
      "Latitude and longitude must be supplied together.",
      {
        code: "INCOMPLETE_LOCATION_COORDINATES",
      },
    );
  }

  const hasCoordinates = hasLatitude && hasLongitude;

  // ====================================================
  // RANGE VALIDATION
  // ====================================================

  if (hasCoordinates) {
    if (latitude < -90 || latitude > 90) {
      throw createLocationError("Latitude must be between -90 and 90.", {
        code: "INVALID_LATITUDE",
      });
    }

    if (longitude < -180 || longitude > 180) {
      throw createLocationError("Longitude must be between -180 and 180.", {
        code: "INVALID_LONGITUDE",
      });
    }
  }

  // ====================================================
  // TIMESTAMP
  //
  // For a live request:
  // use server time.
  //
  // For stored WalletWise audit data:
  // use the stored historical time.
  // ====================================================

  let capturedAt = new Date(now);

  if (trustCapturedAt) {
    const storedTimestamp = normalizeStoredTimestamp(location.capturedAt);

    if (storedTimestamp) {
      capturedAt = storedTimestamp;
    }
  }

  const normalized = {
    latitude: hasCoordinates ? coarsenCoordinate(latitude) : null,

    longitude: hasCoordinates ? coarsenCoordinate(longitude) : null,

    countryCode: normalizeCountryCode(location.countryCode),

    region: normalizeOptionalString(location.region, 100),

    city: normalizeOptionalString(location.city, 100),

    source: normalizeOptionalString(location.source, 50),

    capturedAt,
  };

  const hasLocationData =
    normalized.latitude !== null ||
    normalized.longitude !== null ||
    normalized.countryCode !== null ||
    normalized.region !== null ||
    normalized.city !== null;

  return hasLocationData ? normalized : null;
};

// DEGREES → RADIANS

const toRadians = (degrees) => {
  return degrees * (Math.PI / 180);
};

// DISTANCE
//
// Haversine formula.
//
// Returns kilometres.
//
// Both inputs are expected to be trusted/normalized
// WalletWise location structures.

const calculateDistanceKm = (first, second) => {
  const firstLocation = normalizeLocation(first, {
    trustCapturedAt: true,
  });

  const secondLocation = normalizeLocation(second, {
    trustCapturedAt: true,
  });

  if (!firstLocation || !secondLocation) {
    return null;
  }

  const { latitude: lat1, longitude: lon1 } = firstLocation;

  const { latitude: lat2, longitude: lon2 } = secondLocation;

  if (lat1 === null || lon1 === null || lat2 === null || lon2 === null) {
    return null;
  }

  const deltaLat = toRadians(lat2 - lat1);

  const deltaLon = toRadians(lon2 - lon1);

  const a =
    Math.sin(deltaLat / 2) ** 2 +
    Math.cos(toRadians(lat1)) *
      Math.cos(toRadians(lat2)) *
      Math.sin(deltaLon / 2) ** 2;

  const c =
    2 *
    Math.atan2(
      Math.sqrt(a),

      Math.sqrt(1 - a),
    );

  return EARTH_RADIUS_KM * c;
};

// COUNTRY CHANGE

const hasCountryChanged = (previousLocation, currentLocation) => {
  const previous = normalizeLocation(previousLocation, {
    trustCapturedAt: true,
  });

  const current = normalizeLocation(currentLocation, {
    trustCapturedAt: true,
  });

  if (!previous?.countryCode || !current?.countryCode) {
    return false;
  }

  return previous.countryCode !== current.countryCode;
};

// REGION CHANGE

const hasRegionChanged = (previousLocation, currentLocation) => {
  const previous = normalizeLocation(previousLocation, {
    trustCapturedAt: true,
  });

  const current = normalizeLocation(currentLocation, {
    trustCapturedAt: true,
  });

  if (!previous?.region || !current?.region) {
    return false;
  }

  return (
    previous.region.toLocaleLowerCase() !== current.region.toLocaleLowerCase()
  );
};

// TRAVEL EVALUATION
//
// previousLocation:
// stored WalletWise audit location.
//
// currentLocation:
// already normalized by normalizeLocation(), meaning its
// capturedAt came from server time.
//
// Location changes are signals, not proof of compromise.

const evaluateTravel = ({ previousLocation, currentLocation }) => {
  const previous = normalizeLocation(previousLocation, {
    trustCapturedAt: true,
  });

  const current = normalizeLocation(currentLocation, {
    trustCapturedAt: true,
  });

  if (!previous || !current) {
    return {
      available: false,

      previous: previous ?? null,

      current: current ?? null,

      distanceKm: null,

      elapsedHours: null,

      estimatedSpeedKmh: null,

      countryChanged: false,

      regionChanged: false,

      impossibleTravel: false,
    };
  }

  const countryChanged = Boolean(
    previous.countryCode &&
    current.countryCode &&
    previous.countryCode !== current.countryCode,
  );

  const regionChanged = Boolean(
    previous.region &&
    current.region &&
    previous.region.toLocaleLowerCase() !== current.region.toLocaleLowerCase(),
  );

  const distanceKm = calculateDistanceKm(previous, current);

  const previousTime = previous.capturedAt?.getTime();

  const currentTime = current.capturedAt?.getTime();

  const hasValidTimes =
    Number.isFinite(previousTime) &&
    Number.isFinite(currentTime) &&
    currentTime > previousTime;

  const elapsedHours = hasValidTimes
    ? (currentTime - previousTime) / 3_600_000
    : null;

  const estimatedSpeedKmh =
    distanceKm !== null && elapsedHours !== null && elapsedHours > 0
      ? distanceKm / elapsedHours
      : null;

  // ====================================================
  // IMPOSSIBLE TRAVEL
  //
  // Conservative threshold:
  //
  // distance >= 500 km
  // AND
  // calculated speed > 900 km/h
  //
  // This is only a risk signal.
  // ====================================================

  const impossibleTravel = Boolean(
    distanceKm !== null &&
    distanceKm >= 500 &&
    estimatedSpeedKmh !== null &&
    estimatedSpeedKmh > 900,
  );

  return {
    available: true,

    previous,

    current,

    distanceKm: distanceKm === null ? null : Math.round(distanceKm),

    elapsedHours:
      elapsedHours === null ? null : Number(elapsedHours.toFixed(2)),

    estimatedSpeedKmh:
      estimatedSpeedKmh === null ? null : Math.round(estimatedSpeedKmh),

    countryChanged,
    regionChanged,

    impossibleTravel,
  };
};

// SAFE AUDIT LOCATION
//
// Only coarse location is written into security audit
// metadata.
//
// capturedAt has already been generated by WalletWise,
// not accepted as a trusted client value.

const toAuditLocation = (location) => {
  const normalized = normalizeLocation(location, {
    trustCapturedAt: true,
  });

  if (!normalized) {
    return null;
  }

  return {
    countryCode: normalized.countryCode,

    region: normalized.region,

    city: normalized.city,

    latitude: normalized.latitude,

    longitude: normalized.longitude,

    source: normalized.source,

    capturedAt: normalized.capturedAt,
  };
};

// EXPORT

const locationService = {
  normalizeLocation,

  calculateDistanceKm,

  hasCountryChanged,
  hasRegionChanged,

  evaluateTravel,

  toAuditLocation,
};

export default locationService;
