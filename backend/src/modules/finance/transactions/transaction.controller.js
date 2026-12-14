import transactionService from "./transaction.service.js";

import {
  createTransactionSchema,
  updateTransactionSchema,
} from "./transaction.validation.js";

// CREATE A NEW TRANSACTION
export const createTransaction = async (req, res, next) => {
  try {
    // VALIDATE REQUEST BODY
    const transactionData = createTransactionSchema.parse(req.body);

    // CREATE TRANSACTION THROUGH SERVICE LAYER
    const transaction = await transactionService.createTransaction(
      req.workspaceId,
      transactionData,
    );

    // RETURN CREATED TRANSACTION
    res.status(201).json({
      success: true,
      data: transaction,
    });
  } catch (error) {
    next(error);
  }
};

// GET ALL TRANSACTIONS
export const getTransactions = async (req, res, next) => {
  try {
    // GET ALL TRANSACTIONS FOR THE CURRENT WORKSPACE
    const transactions = await transactionService.getTransactions(
      req.workspaceId,
    );

    // RETURN TRANSACTIONS
    res.status(200).json({
      success: true,
      data: transactions,
    });
  } catch (error) {
    next(error);
  }
};

// GET ONE TRANSACTION
export const getTransaction = async (req, res, next) => {
  try {
    // GET TRANSACTION ID FROM URL
    const { transactionId } = req.params;

    // GET TRANSACTION THROUGH SERVICE LAYER
    const transaction = await transactionService.getTransaction(
      req.workspaceId,
      transactionId,
    );

    // RETURN TRANSACTION
    res.status(200).json({
      success: true,
      data: transaction,
    });
  } catch (error) {
    next(error);
  }
};

// UPDATE A TRANSACTION
export const updateTransaction = async (req, res, next) => {
  try {
    // GET TRANSACTION ID FROM URL
    const { transactionId } = req.params;

    // VALIDATE REQUEST BODY
    const transactionData = updateTransactionSchema.parse(req.body);

    // UPDATE TRANSACTION THROUGH SERVICE LAYER
    const transaction = await transactionService.updateTransaction(
      req.workspaceId,
      transactionId,
      transactionData,
    );

    // RETURN UPDATED TRANSACTION
    res.status(200).json({
      success: true,
      data: transaction,
    });
  } catch (error) {
    next(error);
  }
};

// DELETE A TRANSACTION
export const deleteTransaction = async (req, res, next) => {
  try {
    // GET TRANSACTION ID FROM URL
    const { transactionId } = req.params;

    // DELETE TRANSACTION THROUGH SERVICE LAYER
    const transaction = await transactionService.deleteTransaction(
      req.workspaceId,
      transactionId,
    );

    // RETURN DELETED TRANSACTION
    res.status(200).json({
      success: true,
      message: "Transaction deleted successfully.",
      data: transaction,
    });
  } catch (error) {
    next(error);
  }
};
