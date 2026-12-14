// IMPORT SERVICE
import accountService from "./account.service.js";

// IMPORT VALIDATION
import {
  createAccountSchema,
  updateAccountSchema,
} from "./account.validation.js";

// CREATE A NEW ACCOUNT
export const createAccount = async (req, res, next) => {
  // ASYNC CONTINUE RUNNING WHILST WAITIN FOR THE DATA FROM POSGRES
  try {
    const accountData = createAccountSchema.parse(req.body); // CHANGING THE SCHEMA

    const account = await accountService.createAccount(
      // AWAIT DATA FROM POSGRES THAT SERVICE IS TALKING TO THE BACKEND (SERVICE)
      req.workspaceId,
      accountData,
    );

    res.status(201).json({
      success: true,
      data: account,
    });
  } catch (error) {
    next(error);
  }
};

// GET ALL ACCOUNTS
export const getAccounts = async (req, res, next) => {
  try {
    const accounts = await accountService.getAccounts(req.workspaceId);

    res.status(200).json({
      success: true,
      data: accounts,
    });
  } catch (error) {
    next(error);
  }
};

// GET ONE ACCOUNT
export const getAccount = async (req, res, next) => {
  try {
    const { accountId } = req.params; // PARAMS TAKES FROM YOURR URL

    const account = await accountService.getAccount(req.workspaceId, accountId);

    res.status(200).json({
      success: true,
      data: account,
    });
  } catch (error) {
    next(error);
  }
};

// UPDATE AN ACCOUNT
export const updateAccount = async (req, res, next) => {
  try {
    const { accountId } = req.params;

    const accountData = updateAccountSchema.parse(req.body);

    const account = await accountService.updateAccount(
      req.workspaceId,
      accountId,
      accountData,
    );

    res.status(200).json({
      success: true,
      data: account,
    });
  } catch (error) {
    next(error);
  }
};

// ARCHIVE AN ACCOUNT
export const archiveAccount = async (req, res, next) => {
  try {
    const { accountId } = req.params;

    const account = await accountService.archiveAccount(
      req.workspaceId,
      accountId,
    );

    res.status(200).json({
      success: true,
      message: "Account archived successfully.",
      data: account,
    });
  } catch (error) {
    next(error);
  }
};
