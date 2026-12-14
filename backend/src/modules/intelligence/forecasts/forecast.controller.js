import forecastService from "./forecast.service.js";

import { forecastPeriodSchema } from "./forecast.validation.js";

// MONTHLY FORECAST

export const getMonthlyForecast = async (req, res, next) => {
  try {
    const { year, month, asOf } = forecastPeriodSchema.parse(req.query);

    const forecast = await forecastService.getMonthlyForecast(
      req.workspaceId,
      year,
      month,
      asOf,
    );

    res.status(200).json({
      success: true,
      data: forecast,
    });
  } catch (error) {
    next(error);
  }
};
