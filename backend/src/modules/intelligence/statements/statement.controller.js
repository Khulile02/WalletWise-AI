import statementService from "./statement.service.js";

import statementApprovalService from "./statement.approval.service.js";

import statementCommitService from "./statement.commit.service.js";

import {
  statementReviewSchema,
  statementApprovalSchema,
  statementCommitSchema,
} from "./statement.validation.js";

// REVIEW

export const reviewStatement = async (req, res, next) => {
  try {
    const data = statementReviewSchema.parse(req.body);

    const result = await statementService.reviewStatement(
      req.workspaceId,
      data,
    );

    res.status(200).json({
      success: true,

      data: result,
    });
  } catch (error) {
    next(error);
  }
};

// APPROVE

export const approveStatement = async (req, res, next) => {
  try {
    const data = statementApprovalSchema.parse(req.body);

    const result = await statementApprovalService.approveStatement(
      req.workspaceId,
      data,
    );

    res.status(200).json({
      success: true,

      data: result,
    });
  } catch (error) {
    next(error);
  }
};

// COMMIT

export const commitStatement = async (req, res, next) => {
  try {
    const data = statementCommitSchema.parse(req.body);

    const result = await statementCommitService.commitStatement(
      req.workspaceId,
      data,
    );

    res.status(201).json({
      success: true,

      data: result,
    });
  } catch (error) {
    next(error);
  }
};
