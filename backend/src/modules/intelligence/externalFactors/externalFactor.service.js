import externalFactorRepository from "./externalFactor.repository.js";

// NUMBER

const toNumber = (value) => {
  const number = Number(value ?? 0);

  return Number.isFinite(number) ? number : 0;
};

// MAP FACTOR

const mapFactor = (factor) => {
  return {
    id: factor.id,

    type: factor.type,

    year: factor.year,

    month: factor.month,

    changePercentage: Number(factor.changePercentage),

    source: factor.source,

    note: factor.note,

    isActive: factor.isActive,

    createdAt: factor.createdAt,

    updatedAt: factor.updatedAt,
  };
};

// CREATE

const createExternalFactor = async (workspaceId, factorData) => {
  const existing = await externalFactorRepository.findExact(
    workspaceId,
    factorData.type,
    factorData.year,
    factorData.month,
  );

  if (existing) {
    const error = new Error(
      `An external factor for ${factorData.type} already exists for ${factorData.year}-${String(
        factorData.month,
      ).padStart(2, "0")}.`,
    );

    error.statusCode = 409;

    throw error;
  }

  const factor = await externalFactorRepository.create(workspaceId, factorData);

  return mapFactor(factor);
};

// ALL

const getExternalFactors = async (workspaceId) => {
  const factors = await externalFactorRepository.findAll(workspaceId);

  return factors.map(mapFactor);
};

// ONE

const getExternalFactor = async (workspaceId, factorId) => {
  const factor = await externalFactorRepository.findById(workspaceId, factorId);

  if (!factor) {
    const error = new Error("External factor not found.");

    error.statusCode = 404;

    throw error;
  }

  return mapFactor(factor);
};

// UPDATE

const updateExternalFactor = async (workspaceId, factorId, factorData) => {
  const factor = await externalFactorRepository.update(
    workspaceId,
    factorId,
    factorData,
  );

  if (!factor) {
    const error = new Error("External factor not found.");

    error.statusCode = 404;

    throw error;
  }

  return mapFactor(factor);
};

// ARCHIVE

const archiveExternalFactor = async (workspaceId, factorId) => {
  const factor = await externalFactorRepository.archive(workspaceId, factorId);

  if (!factor) {
    const error = new Error("External factor not found.");

    error.statusCode = 404;

    throw error;
  }

  return {
    id: factor.id,

    isActive: false,
  };
};

// MONTHLY FACTORS
//
// This is the main output Forecasts will consume.
//
// Not every external factor should blindly affect every
// part of the forecast.
//
// V1 mapping:
//
// INFLATION
// → general spending pressure
//
// FUEL_PRICE
// → Fuel category
//
// ELECTRICITY
// → Utilities category
//
// INTEREST_RATE
// → Debt interest pressure
//
// EXCHANGE_RATE
// → currently informational only

const getMonthlyFactors = async (workspaceId, year, month) => {
  const factors = await externalFactorRepository.findByPeriod(
    workspaceId,
    year,
    month,
  );

  const mappedFactors = factors.map(mapFactor);

  const byType = Object.fromEntries(
    mappedFactors.map((factor) => [factor.type, factor]),
  );

  const inflation = toNumber(byType.INFLATION?.changePercentage);

  const fuel = toNumber(byType.FUEL_PRICE?.changePercentage);

  const electricity = toNumber(byType.ELECTRICITY?.changePercentage);

  const interestRate = toNumber(byType.INTEREST_RATE?.changePercentage);

  const exchangeRate = toNumber(byType.EXCHANGE_RATE?.changePercentage);

  return {
    period: {
      year,
      month,
    },

    factorCount: mappedFactors.length,

    factors: mappedFactors,

    adjustments: {
      generalSpendingPercentage: inflation,

      fuelPercentage: fuel,

      utilitiesPercentage: electricity,

      debtInterestPercentage: interestRate,

      exchangeRatePercentage: exchangeRate,
    },

    hasExternalFactors: mappedFactors.length > 0,
  };
};

// EXPORT

const externalFactorService = {
  createExternalFactor,
  getExternalFactors,
  getExternalFactor,
  updateExternalFactor,
  archiveExternalFactor,
  getMonthlyFactors,
};

export default externalFactorService;
