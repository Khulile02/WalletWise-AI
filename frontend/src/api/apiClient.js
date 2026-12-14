import axios from "axios";

// CONFIG

const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL || "http://localhost:5020/api/v1";

// STORAGE KEYS

const ACCESS_TOKEN_KEY = "walletwise_access_token";

const REFRESH_TOKEN_KEY = "walletwise_refresh_token";

const DEVICE_KEY = "walletwise_device_key";

// MAIN API CLIENT

const apiClient = axios.create({
  baseURL: API_BASE_URL,

  timeout: 15000,
});

// RAW AUTH CLIENT
//
// IMPORTANT:
//
// This client has NO auth interceptors.
//
// It prevents:
// - recursive refresh requests
// - recursive development login
// - interceptor loops

const authClient = axios.create({
  baseURL: API_BASE_URL,

  timeout: 15000,
});

// TOKEN STORAGE

const getAccessToken = () => {
  return localStorage.getItem(ACCESS_TOKEN_KEY);
};

const getRefreshToken = () => {
  return localStorage.getItem(REFRESH_TOKEN_KEY);
};

const saveTokens = (tokens) => {
  const accessToken = tokens?.accessToken ?? null;

  const refreshToken = tokens?.refreshToken ?? null;

  if (accessToken) {
    localStorage.setItem(ACCESS_TOKEN_KEY, accessToken);
  }

  if (refreshToken) {
    localStorage.setItem(REFRESH_TOKEN_KEY, refreshToken);
  }
};

const clearTokens = () => {
  localStorage.removeItem(ACCESS_TOKEN_KEY);

  localStorage.removeItem(REFRESH_TOKEN_KEY);
};

// DEVICE KEY
//
// WalletWise expects a stable browser/device identifier.
//
// This is NOT a MAC address.
//
// It identifies this browser installation.

const getDeviceKey = () => {
  let deviceKey = localStorage.getItem(DEVICE_KEY);

  if (deviceKey) {
    return deviceKey;
  }

  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    deviceKey = `walletwise-web-${crypto.randomUUID()}`;
  } else {
    deviceKey = `walletwise-web-${Date.now()}-${Math.random()
      .toString(36)
      .slice(2)}`;
  }

  localStorage.setItem(DEVICE_KEY, deviceKey);

  return deviceKey;
};

// RESPONSE TOKEN EXTRACTION
//
// Supports:
//
// {
//   data: {
//     tokens: {...}
//   }
// }
//
// and:
//
// {
//   tokens: {...}
// }
//
// so the client remains tolerant of controller wrapping.

const getTokensFromResponse = (response) => {
  return response?.data?.data?.tokens ?? response?.data?.tokens ?? null;
};

// DEVELOPMENT SESSION
//
// Only used automatically while running Vite in DEV.
//
// Production must eventually use the real login flow.

let developmentSessionPromise = null;

const createDevelopmentSession = async () => {
  // Never silently use development auth in production.
  if (!import.meta.env.DEV) {
    throw new Error("No WalletWise authentication session is available.");
  }

  // --------------------------------------------------
  // SINGLE-FLIGHT
  //
  // Dashboard can send many requests simultaneously.
  //
  // Without this guard, every request could create
  // its own development session.
  // --------------------------------------------------

  if (developmentSessionPromise) {
    return developmentSessionPromise;
  }

  developmentSessionPromise = (async () => {
    try {
      const response = await authClient.post("/auth/dev/session", {
        deviceKey: getDeviceKey(),

        deviceName: "WalletWise Web",

        deviceType: "DESKTOP",

        browser: navigator.userAgent,

        os: navigator.platform || "Web",
      });

      const tokens = getTokensFromResponse(response);

      if (!tokens?.accessToken || !tokens?.refreshToken) {
        throw new Error(
          "WalletWise development login did not return authentication tokens.",
        );
      }

      saveTokens(tokens);

      return tokens.accessToken;
    } finally {
      developmentSessionPromise = null;
    }
  })();

  return developmentSessionPromise;
};

// ENSURE ACCESS TOKEN

const ensureAccessToken = async () => {
  const accessToken = getAccessToken();

  if (accessToken) {
    return accessToken;
  }

  return createDevelopmentSession();
};

// REFRESH TOKEN
//
// WalletWise rotates refresh tokens.
//
// Very important:
//
// Only ONE refresh may happen at once.
//
// Otherwise:
// Request A uses refresh token X
// Request B also uses refresh token X
//
// A rotates X → Y
// B then reuses X
//
// Your backend correctly treats that as possible token
// theft and revokes the Session.

let refreshPromise = null;

const refreshAccessToken = async () => {
  if (refreshPromise) {
    return refreshPromise;
  }

  refreshPromise = (async () => {
    const refreshToken = getRefreshToken();

    if (!refreshToken) {
      throw new Error("No WalletWise refresh token is available.");
    }

    const response = await authClient.post("/auth/refresh", {
      refreshToken,
    });

    const tokens = getTokensFromResponse(response);

    if (!tokens?.accessToken || !tokens?.refreshToken) {
      throw new Error(
        "WalletWise token refresh did not return new authentication tokens.",
      );
    }

    saveTokens(tokens);

    return tokens.accessToken;
  })();

  try {
    return await refreshPromise;
  } finally {
    refreshPromise = null;
  }
};

// REQUEST INTERCEPTOR
//
// Every normal API request:
//
// request
//   ↓
// ensure session
//   ↓
// add Bearer token
//   ↓
// backend

apiClient.interceptors.request.use(
  async (config) => {
    const accessToken = await ensureAccessToken();

    if (accessToken) {
      config.headers = config.headers ?? {};

      config.headers.Authorization = `Bearer ${accessToken}`;
    }

    return config;
  },

  (error) => Promise.reject(error),
);

// RESPONSE INTERCEPTOR
//
// If access JWT expires:
//
// 401
//  ↓
// use refresh token once
//  ↓
// receive rotated access + refresh token
//  ↓
// retry original request
//
// If refresh is no longer valid in development:
//
// create a fresh development session
// and retry once.

apiClient.interceptors.response.use(
  (response) => response,

  async (error) => {
    const originalRequest = error.config;

    const status = error.response?.status;

    // --------------------------------------------------
    // NOT AUTH FAILURE
    // --------------------------------------------------

    if (status !== 401 || !originalRequest) {
      const message =
        error.response?.data?.message ||
        error.message ||
        "Unable to connect to WalletWise.";

      console.error("WalletWise API Error:", message);

      return Promise.reject(error);
    }

    // --------------------------------------------------
    // ALREADY RETRIED
    // --------------------------------------------------

    if (originalRequest._walletWiseRetry) {
      clearTokens();

      return Promise.reject(error);
    }

    originalRequest._walletWiseRetry = true;

    try {
      // =================================================
      // TRY REFRESH FIRST
      // =================================================

      let accessToken = null;

      if (getRefreshToken()) {
        try {
          accessToken = await refreshAccessToken();
        } catch (refreshError) {
          console.warn(
            "WalletWise refresh failed. Creating a new development session.",
          );

          clearTokens();
        }
      }

      // =================================================
      // NO VALID REFRESH
      //
      // Development fallback only.
      // =================================================

      if (!accessToken) {
        accessToken = await createDevelopmentSession();
      }

      // =================================================
      // RETRY ORIGINAL REQUEST
      // =================================================

      originalRequest.headers = originalRequest.headers ?? {};

      originalRequest.headers.Authorization = `Bearer ${accessToken}`;

      return apiClient(originalRequest);
    } catch (authError) {
      clearTokens();

      const message =
        authError.response?.data?.message ||
        authError.message ||
        "WalletWise authentication failed.";

      console.error("WalletWise Authentication Error:", message);

      return Promise.reject(authError);
    }
  },
);

// AUTH HELPERS
//
// Useful later for Login/Logout UI.

export const walletWiseAuth = {
  getAccessToken,

  getRefreshToken,

  clearTokens,

  createDevelopmentSession,
};

export default apiClient;
