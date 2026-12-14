import billService from "./bill.service.js";

import {
  createBillSchema,
  updateBillSchema,
  billIdSchema,
  billActiveSchema,
  billPeriodSchema,
} from "./bill.validation.js";

// CREATE

export const createBill = async (req, res, next) => {
  try {
    const billData = createBillSchema.parse(req.body);

    const bill = await billService.createBill(req.workspaceId, billData);

    res.status(201).json({
      success: true,
      data: bill,
    });
  } catch (error) {
    next(error);
  }
};

// ALL

export const getBills = async (req, res, next) => {
  try {
    const bills = await billService.getBills(req.workspaceId);

    res.status(200).json({
      success: true,
      data: bills,
    });
  } catch (error) {
    next(error);
  }
};

// ACTIVE

export const getActiveBills = async (req, res, next) => {
  try {
    const bills = await billService.getActiveBills(req.workspaceId);

    res.status(200).json({
      success: true,
      data: bills,
    });
  } catch (error) {
    next(error);
  }
};

// MONTHLY

export const getMonthlyBills = async (req, res, next) => {
  try {
    const { year, month } = billPeriodSchema.parse(req.query);

    const summary = await billService.getMonthlyBills(
      req.workspaceId,
      year,
      month,
    );

    res.status(200).json({
      success: true,
      data: summary,
    });
  } catch (error) {
    next(error);
  }
};

// ONE

export const getBill = async (req, res, next) => {
  try {
    const { billId } = billIdSchema.parse(req.params);

    const bill = await billService.getBill(req.workspaceId, billId);

    res.status(200).json({
      success: true,
      data: bill,
    });
  } catch (error) {
    next(error);
  }
};

// UPDATE

export const updateBill = async (req, res, next) => {
  try {
    const { billId } = billIdSchema.parse(req.params);

    const billData = updateBillSchema.parse(req.body);

    const bill = await billService.updateBill(
      req.workspaceId,
      billId,
      billData,
    );

    res.status(200).json({
      success: true,
      data: bill,
    });
  } catch (error) {
    next(error);
  }
};

// ACTIVE STATE

export const setBillActive = async (req, res, next) => {
  try {
    const { billId } = billIdSchema.parse(req.params);

    const { isActive } = billActiveSchema.parse(req.body);

    const bill = await billService.setBillActive(
      req.workspaceId,
      billId,
      isActive,
    );

    res.status(200).json({
      success: true,
      data: bill,
    });
  } catch (error) {
    next(error);
  }
};

// ARCHIVE

export const deleteBill = async (req, res, next) => {
  try {
    const { billId } = billIdSchema.parse(req.params);

    await billService.archiveBill(req.workspaceId, billId);

    res.status(200).json({
      success: true,

      message: "Bill archived successfully.",
    });
  } catch (error) {
    next(error);
  }
};
