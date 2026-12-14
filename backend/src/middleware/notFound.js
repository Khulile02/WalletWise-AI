// NOT FOUND MIDDLEWARE
//
// Runs after all application routes.
//
// If no route handled the request, this middleware
// creates a standard WalletWise 404 error and forwards
// it to errorHandler.js.

// SAFE PATH
//
// Do not include raw query strings in error messages.
//
// Example:
//
// /callback?token=SECRET
//
// becomes:
//
// /callback

const getSafePath = (req) => {
  const baseUrl = typeof req.baseUrl === "string" ? req.baseUrl : "";

  const path = typeof req.path === "string" ? req.path : "";

  return `${baseUrl}${path}` || "/";
};

// NOT FOUND

const notFound = (req, res, next) => {
  const method = String(req.method ?? "UNKNOWN")
    .trim()
    .toUpperCase();

  const path = getSafePath(req);

  const error = new Error(`Route ${method} ${path} was not found.`);

  error.statusCode = 404;

  error.code = "ROUTE_NOT_FOUND";

  error.requestId = req.requestId ?? null;

  return next(error);
};

// EXPORT

export default notFound;
