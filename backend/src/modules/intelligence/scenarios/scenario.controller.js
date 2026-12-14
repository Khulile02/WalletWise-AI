import scenarioService from "./scenario.service.js";

import { monthlyScenarioSchema } from "./scenario.validation.js";

// RUN MONTHLY SCENARIO

export const runMonthlyScenario = async (req, res, next) => {
  try {
    const scenarioData = monthlyScenarioSchema.parse(req.body);

    const scenario = await scenarioService.runMonthlyScenario(
      req.workspaceId,
      scenarioData,
    );

    res.status(200).json({
      success: true,

      data: scenario,
    });
  } catch (error) {
    next(error);
  }
};
