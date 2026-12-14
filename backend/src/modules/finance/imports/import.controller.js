import importService from "./import.service.js";

import {
  importCsvSchema,
  importIdSchema,
  importDecisionsSchema,
} from "./import.validation.js";

// UPLOAD CSV

export const importCsv = async (req, res, next) => {
  try {
    const data = importCsvSchema.parse(req.body);

    const result = await importService.importCsv({
      workspaceId: req.workspaceId,

      accountId: data.accountId,

      sourceBank: data.sourceBank ?? null,

      useAI: data.useAI,

      file: req.file,
    });

    res.status(result.duplicateFile ? 200 : 201).json({
      success: true,

      data: result,
    });
  } catch (error) {
    next(error);
  }
};

// LIST IMPORTS

export const listImports = async (req, res, next) => {
  try {
    const result = await importService.listImports(req.workspaceId);

    res.status(200).json({
      success: true,

      data: result,
    });
  } catch (error) {
    next(error);
  }
};

// GET IMPORT

export const getImport = async (req, res, next) => {
  try {
    const { importId } = importIdSchema.parse(req.params);

    const result = await importService.getImport(req.workspaceId, importId);

    res.status(200).json({
      success: true,

      data: result,
    });
  } catch (error) {
    next(error);
  }
};

// SAVE DECISIONS

export const saveImportDecisions = async (req, res, next) => {
  try {
    const { importId } = importIdSchema.parse(req.params);

    const { decisions } = importDecisionsSchema.parse(req.body);

    const result = await importService.saveImportDecisions(
      req.workspaceId,
      importId,
      decisions,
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

export const commitImport = async (req, res, next) => {
  try {
    const { importId } = importIdSchema.parse(req.params);

    const result = await importService.commitImport(req.workspaceId, importId);

    res.status(result.alreadyCommitted ? 200 : 201).json({
      success: true,

      data: result,
    });
  } catch (error) {
    next(error);
  }
};
