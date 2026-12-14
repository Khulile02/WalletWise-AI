import insightService from "./insight.service.js";

import { insightPeriodSchema } from "./insight.validation.js";

// MONTHLY INSIGHTS

export const getMonthlyInsights = async (req, res, next) => {
  try {
    const { year, month } = insightPeriodSchema.parse(req.query);

    const insights = await insightService.getMonthlyInsights(
      req.workspaceId,
      year,
      month,
    );

    res.status(200).json({
      success: true,
      data: insights,
    });
  } catch (error) {
    next(error);
  }
};
