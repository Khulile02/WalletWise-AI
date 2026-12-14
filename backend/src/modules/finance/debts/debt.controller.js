import debtService from "./debt.service.js";

import {
  createDebtSchema,
  updateDebtSchema,
  debtIdSchema,
  debtActiveSchema,
} from "./debt.validation.js";

// CREATE

export const createDebt = async (req, res, next) => {
  try {
    const debtData = createDebtSchema.parse(req.body);

    const debt = await debtService.createDebt(req.workspaceId, debtData);

    res.status(201).json({
      success: true,
      data: debt,
    });
  } catch (error) {
    next(error);
  }
};

// GET ALL

export const getDebts = async (req, res, next) => {
  try {
    const debts = await debtService.getDebts(req.workspaceId);

    res.status(200).json({
      success: true,
      data: debts,
    });
  } catch (error) {
    next(error);
  }
};

// GET ACTIVE

export const getActiveDebts = async (req, res, next) => {
  try {
    const debts = await debtService.getActiveDebts(req.workspaceId);

    res.status(200).json({
      success: true,
      data: debts,
    });
  } catch (error) {
    next(error);
  }
};

// SUMMARY

export const getDebtSummary = async (req, res, next) => {
  try {
    const summary = await debtService.getDebtSummary(req.workspaceId);

    res.status(200).json({
      success: true,
      data: summary,
    });
  } catch (error) {
    next(error);
  }
};

// GET ONE

export const getDebt = async (req, res, next) => {
  try {
    const { debtId } = debtIdSchema.parse(req.params);

    const debt = await debtService.getDebt(req.workspaceId, debtId);

    res.status(200).json({
      success: true,
      data: debt,
    });
  } catch (error) {
    next(error);
  }
};

// UPDATE

export const updateDebt = async (req, res, next) => {
  try {
    const { debtId } = debtIdSchema.parse(req.params);

    const debtData = updateDebtSchema.parse(req.body);

    const debt = await debtService.updateDebt(
      req.workspaceId,
      debtId,
      debtData,
    );

    res.status(200).json({
      success: true,
      data: debt,
    });
  } catch (error) {
    next(error);
  }
};

// ACTIVE STATE

export const setDebtActive = async (req, res, next) => {
  try {
    const { debtId } = debtIdSchema.parse(req.params);

    const { isActive } = debtActiveSchema.parse(req.body);

    const debt = await debtService.setDebtActive(
      req.workspaceId,
      debtId,
      isActive,
    );

    res.status(200).json({
      success: true,
      data: debt,
    });
  } catch (error) {
    next(error);
  }
};

// ARCHIVE

export const deleteDebt = async (req, res, next) => {
  try {
    const { debtId } = debtIdSchema.parse(req.params);

    await debtService.archiveDebt(req.workspaceId, debtId);

    res.status(200).json({
      success: true,

      message: "Debt archived successfully.",
    });
  } catch (error) {
    next(error);
  }
};
