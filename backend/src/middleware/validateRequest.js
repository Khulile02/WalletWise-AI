// REQUEST VALIDATION MIDDLEWARE
//
// Provides a consistent validation boundary for:
//
// - req.body
// - req.params
// - req.query
//
// Supported usage:
//
// validateRequest(validateBody)
//
// validateRequest({
//   body: validateBody,
//   params: validateParams,
//   query: validateQuery,
// })
//
// A validator receives the current value and may:
//
// 1. Return a normalized value
// 2. Return undefined to keep the original value
// 3. Throw a validation error
//
// Existing WalletWise validation errors with:
// error.statusCode
// error.code
//
// are preserved.

// ERROR

const createValidationError = (
  message = "Request validation failed.",
  { code = "VALIDATION_ERROR", statusCode = 400, details = null } = {},
) => {
  const error = new Error(message);

  error.statusCode = statusCode;

  error.code = code;

  if (details !== null) {
    error.details = details;
  }

  return error;
};

// CHECK VALIDATOR

const isValidator = (value) => {
  if (typeof value === "function") {
    return true;
  }

  if (value && typeof value === "object") {
    if (typeof value.safeParse === "function") {
      return true;
    }

    if (typeof value.parse === "function") {
      return true;
    }

    if (typeof value.validate === "function") {
      return true;
    }
  }

  return false;
};

// NORMALIZE CONFIGURATION
//
// Backward-compatible shorthand:
//
// validateRequest(validateBody)
//
// becomes:
//
// validateRequest({
//   body: validateBody
// })

const normalizeValidationConfig = (config) => {
  if (isValidator(config)) {
    return {
      body: config,

      params: null,

      query: null,
    };
  }

  if (!config || typeof config !== "object" || Array.isArray(config)) {
    throw new Error(
      "validateRequest() requires a validator or validation configuration object.",
    );
  }

  const normalized = {
    body: config.body ?? null,

    params: config.params ?? null,

    query: config.query ?? null,
  };

  for (const [location, validator] of Object.entries(normalized)) {
    if (validator !== null && !isValidator(validator)) {
      throw new Error(
        `Invalid ${location} validator supplied to validateRequest().`,
      );
    }
  }

  return normalized;
};

// NORMALIZE VALIDATION FAILURE

const normalizeValidationFailure = (error, location) => {
  // Existing WalletWise validation errors already carry
  // the correct HTTP information.
  if (error?.statusCode || error?.code) {
    return error;
  }

  // Zod-style errors.
  if (Array.isArray(error?.issues)) {
    return createValidationError(`Invalid request ${location}.`, {
      code: `INVALID_REQUEST_${location.toUpperCase()}`,

      details: error.issues.map((issue) => ({
        path: Array.isArray(issue?.path) ? issue.path.join(".") : null,

        message: issue?.message ?? "Invalid value.",
      })),
    });
  }

  // Joi-style errors.
  if (Array.isArray(error?.details)) {
    return createValidationError(`Invalid request ${location}.`, {
      code: `INVALID_REQUEST_${location.toUpperCase()}`,

      details: error.details.map((detail) => ({
        path: Array.isArray(detail?.path) ? detail.path.join(".") : null,

        message: detail?.message ?? "Invalid value.",
      })),
    });
  }

  return createValidationError(
    error?.message || `Invalid request ${location}.`,
    {
      code: `INVALID_REQUEST_${location.toUpperCase()}`,
    },
  );
};

// RUN VALIDATOR

const runValidator = async ({ validator, value, location }) => {
  if (!validator) {
    return value;
  }

  try {
    // ==================================================
    // FUNCTION VALIDATOR
    //
    // WalletWise currently primarily uses this style.
    // ==================================================

    if (typeof validator === "function") {
      const result = await validator(value);

      return result === undefined ? value : result;
    }

    // ==================================================
    // SAFE PARSE
    //
    // Compatible with Zod-style schemas if introduced
    // later.
    // ==================================================

    if (typeof validator.safeParse === "function") {
      const result = await validator.safeParse(value);

      if (!result.success) {
        throw result.error;
      }

      return result.data;
    }

    // ==================================================
    // PARSE
    // ==================================================

    if (typeof validator.parse === "function") {
      return await validator.parse(value);
    }

    // ==================================================
    // VALIDATE
    //
    // Compatible with Joi-style schemas if introduced
    // later.
    // ==================================================

    if (typeof validator.validate === "function") {
      const result = await validator.validate(value, {
        abortEarly: false,

        stripUnknown: false,
      });

      if (result?.error) {
        throw result.error;
      }

      return result?.value === undefined ? value : result.value;
    }

    throw new Error(
      `No supported validator implementation was found for request ${location}.`,
    );
  } catch (error) {
    throw normalizeValidationFailure(error, location);
  }
};

// VALIDATE REQUEST

const validateRequest = (config) => {
  const validators = normalizeValidationConfig(config);

  return async (req, res, next) => {
    try {
      // =================================================
      // BODY
      // =================================================

      const validatedBody = await runValidator({
        validator: validators.body,

        value: req.body,

        location: "body",
      });

      // =================================================
      // PARAMS
      // =================================================

      const validatedParams = await runValidator({
        validator: validators.params,

        value: req.params,

        location: "params",
      });

      // =================================================
      // QUERY
      //
      // Express versions may expose req.query through a
      // getter, so do not rely on reassigning req.query.
      // =================================================

      const validatedQuery = await runValidator({
        validator: validators.query,

        value: req.query,

        location: "query",
      });

      // =================================================
      // VALIDATED REQUEST DATA
      //
      // Controllers may explicitly consume:
      //
      // req.validated.body
      // req.validated.params
      // req.validated.query
      //
      // This prevents validation middleware from relying
      // on unsafe mutation of Express request properties.
      // =================================================

      req.validated = {
        body: validatedBody,

        params: validatedParams,

        query: validatedQuery,
      };

      // =================================================
      // BODY COMPATIBILITY
      //
      // req.body is writable in Express and many existing
      // WalletWise controllers consume it directly.
      // =================================================

      if (validators.body) {
        req.body = validatedBody;
      }

      // =================================================
      // PARAM COMPATIBILITY
      // =================================================

      if (validators.params) {
        req.params = validatedParams;
      }

      return next();
    } catch (error) {
      return next(error);
    }
  };
};

// EXPORT

export { createValidationError };

export default validateRequest;
