import financialPlanService from "../../../services/planning/financialPlan.service.js";

import { monthlyPlanQuerySchema } from "./planning.validation.js";

// GET MONTHLY FINANCIAL PLAN

export const getMonthlyFinancialPlan = async (req, res, next) => {
  try {
    const { year, month } = monthlyPlanQuerySchema.parse(req.query);

    const plan = await financialPlanService.getMonthlyFinancialPlan(
      req.workspaceId,
      year,
      month,
    );

    res.status(200).json({
      success: true,
      data: plan,
    });
  } catch (error) {
    next(error);
  }
};
