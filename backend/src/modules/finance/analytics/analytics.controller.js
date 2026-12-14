import analyticsService from "./analytics.service.js";

import { analyticsQuerySchema } from "./analytics.validation.js";

// GET SUMMARY
export const getSummary = async (req, res, next) => {
  try {
    const query = analyticsQuerySchema.parse(req.query);

    const summary = await analyticsService.getSummary(req.workspaceId, query);

    res.status(200).json({
      success: true,
      data: summary,
    });
  } catch (error) {
    next(error);
  }
};

// GET CATEGORY BREAKDOWN
export const getCategoryBreakdown = async (req, res, next) => {
  try {
    const query = analyticsQuerySchema.parse(req.query);

    const categories = await analyticsService.getCategoryBreakdown(
      req.workspaceId,
      query,
    );

    res.status(200).json({
      success: true,
      data: categories,
    });
  } catch (error) {
    next(error);
  }
};

// GET MERCHANT BREAKDOWN
export const getMerchantBreakdown = async (req, res, next) => {
  try {
    const query = analyticsQuerySchema.parse(req.query);

    const merchants = await analyticsService.getMerchantBreakdown(
      req.workspaceId,
      query,
    );

    res.status(200).json({
      success: true,
      data: merchants,
    });
  } catch (error) {
    next(error);
  }
};

// GET MONTHLY TREND
export const getMonthlyTrend = async (req, res, next) => {
  try {
    const query = analyticsQuerySchema.parse(req.query);

    const trend = await analyticsService.getMonthlyTrend(
      req.workspaceId,
      query,
    );

    res.status(200).json({
      success: true,
      data: trend,
    });
  } catch (error) {
    next(error);
  }
};
