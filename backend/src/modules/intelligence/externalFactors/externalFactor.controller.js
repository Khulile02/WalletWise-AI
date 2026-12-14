import externalFactorService from "./externalFactor.service.js";

import {
  createExternalFactorSchema,
  updateExternalFactorSchema,
  externalFactorIdSchema,
  externalFactorPeriodSchema,
} from "./externalFactor.validation.js";

// CREATE

export const createExternalFactor = async (req, res, next) => {
  try {
    const factorData = createExternalFactorSchema.parse(req.body);

    const factor = await externalFactorService.createExternalFactor(
      req.workspaceId,
      factorData,
    );

    res.status(201).json({
      success: true,

      data: factor,
    });
  } catch (error) {
    next(error);
  }
};

// ALL

export const getExternalFactors = async (req, res, next) => {
  try {
    const factors = await externalFactorService.getExternalFactors(
      req.workspaceId,
    );

    res.status(200).json({
      success: true,

      data: factors,
    });
  } catch (error) {
    next(error);
  }
};

// MONTHLY
//
// Must be registered before /:factorId

export const getMonthlyExternalFactors = async (req, res, next) => {
  try {
    const { year, month } = externalFactorPeriodSchema.parse(req.query);

    const factors = await externalFactorService.getMonthlyFactors(
      req.workspaceId,
      year,
      month,
    );

    res.status(200).json({
      success: true,

      data: factors,
    });
  } catch (error) {
    next(error);
  }
};

// ONE

export const getExternalFactor = async (req, res, next) => {
  try {
    const { factorId } = externalFactorIdSchema.parse(req.params);

    const factor = await externalFactorService.getExternalFactor(
      req.workspaceId,
      factorId,
    );

    res.status(200).json({
      success: true,

      data: factor,
    });
  } catch (error) {
    next(error);
  }
};

// UPDATE

export const updateExternalFactor = async (req, res, next) => {
  try {
    const { factorId } = externalFactorIdSchema.parse(req.params);

    const factorData = updateExternalFactorSchema.parse(req.body);

    const factor = await externalFactorService.updateExternalFactor(
      req.workspaceId,
      factorId,
      factorData,
    );

    res.status(200).json({
      success: true,

      data: factor,
    });
  } catch (error) {
    next(error);
  }
};

// ARCHIVE

export const deleteExternalFactor = async (req, res, next) => {
  try {
    const { factorId } = externalFactorIdSchema.parse(req.params);

    await externalFactorService.archiveExternalFactor(
      req.workspaceId,
      factorId,
    );

    res.status(200).json({
      success: true,

      message: "External factor archived successfully.",
    });
  } catch (error) {
    next(error);
  }
};
