import balanceService from "./balance.service.js";

import { accountIdSchema, recordBalanceSchema } from "./balance.validation.js";

// GET REMAINING

export const getRemaining = async (req, res, next) => {
  try {
    const remaining = await balanceService.getRemaining(req.workspaceId);

    res.status(200).json({
      success: true,
      data: remaining,
    });
  } catch (error) {
    next(error);
  }
};

// RECORD BALANCE SNAPSHOT

export const recordBalance = async (req, res, next) => {
  try {
    const { accountId } = accountIdSchema.parse(req.params);

    const balanceData = recordBalanceSchema.parse(req.body);

    const balance = await balanceService.recordBalance(
      req.workspaceId,
      accountId,
      balanceData,
    );

    res.status(201).json({
      success: true,
      data: balance,
    });
  } catch (error) {
    next(error);
  }
};
