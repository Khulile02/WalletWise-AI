import merchantService from "./merchant.service.js";

import {
  createMerchantSchema,
  updateMerchantSchema,
} from "./merchant.validation.js";

// CREATE MERCHANT
export const createMerchant = async (req, res, next) => {
  try {
    const merchantData = createMerchantSchema.parse(req.body);

    const merchant = await merchantService.createMerchant(
      req.workspaceId,
      merchantData,
    );

    res.status(201).json({
      success: true,
      data: merchant,
    });
  } catch (error) {
    next(error);
  }
};

// GET ALL MERCHANTS
export const getMerchants = async (req, res, next) => {
  try {
    const merchants = await merchantService.getMerchants(req.workspaceId);

    res.status(200).json({
      success: true,
      data: merchants,
    });
  } catch (error) {
    next(error);
  }
};

// GET ONE MERCHANT
export const getMerchant = async (req, res, next) => {
  try {
    const { merchantId } = req.params;

    const merchant = await merchantService.getMerchant(
      req.workspaceId,
      merchantId,
    );

    res.status(200).json({
      success: true,
      data: merchant,
    });
  } catch (error) {
    next(error);
  }
};

// UPDATE MERCHANT
export const updateMerchant = async (req, res, next) => {
  try {
    const { merchantId } = req.params;

    const merchantData = updateMerchantSchema.parse(req.body);

    const merchant = await merchantService.updateMerchant(
      req.workspaceId,
      merchantId,
      merchantData,
    );

    res.status(200).json({
      success: true,
      data: merchant,
    });
  } catch (error) {
    next(error);
  }
};

// ARCHIVE MERCHANT
export const archiveMerchant = async (req, res, next) => {
  try {
    const { merchantId } = req.params;

    const merchant = await merchantService.archiveMerchant(
      req.workspaceId,
      merchantId,
    );

    res.status(200).json({
      success: true,
      message: "Merchant archived successfully.",
      data: merchant,
    });
  } catch (error) {
    next(error);
  }
};
