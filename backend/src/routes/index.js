import { Router } from "express";

// PLATFORM / SECURITY

import authRoutes from "../modules/platform/auth/auth.routes.js";

import securityRoutes from "../modules/security/security.routes.js";

// FINANCE

import accountRoutes from "../modules/finance/accounts/account.routes.js";

import transactionRoutes from "../modules/finance/transactions/transaction.routes.js";

import categoryRoutes from "../modules/finance/categories/category.routes.js";

import merchantRoutes from "../modules/finance/merchants/merchant.routes.js";

import importRoutes from "../modules/finance/imports/import.routes.js";

import analyticsRoutes from "../modules/finance/analytics/analytics.routes.js";

import budgetRoutes from "../modules/finance/budgets/budget.routes.js";

import goalRoutes from "../modules/finance/goals/goal.routes.js";

import planningRoutes from "../modules/finance/planning/planning.routes.js";

import balanceRoutes from "../modules/finance/balances/balance.routes.js";

import debtRoutes from "../modules/finance/debts/debt.routes.js";

import billRoutes from "../modules/finance/bills/bill.routes.js";

// INTELLIGENCE

import insightRoutes from "../modules/intelligence/insights/insight.routes.js";

import forecastRoutes from "../modules/intelligence/forecasts/forecast.routes.js";

import externalFactorRoutes from "../modules/intelligence/externalFactors/externalFactor.routes.js";

import scenarioRoutes from "../modules/intelligence/scenarios/scenario.routes.js";

import coachRoutes from "../modules/intelligence/coach/coach.routes.js";

import statementRoutes from "../modules/intelligence/statements/statement.routes.js";

import suggestionRoutes from "../modules/intelligence/suggestions/suggestion.routes.js";

import userActivityRoutes from "../modules/intelligence/userActivity/userActivity.routes.js";

// ROUTER

const router = Router();

// PLATFORM / SECURITY

router.use("/auth", authRoutes);

router.use("/security", securityRoutes);

// FINANCE

router.use("/accounts", accountRoutes);

router.use("/transactions", transactionRoutes);

router.use("/categories", categoryRoutes);

router.use("/merchants", merchantRoutes);

router.use("/imports", importRoutes);

router.use("/analytics", analyticsRoutes);

router.use("/budgets", budgetRoutes);

router.use("/goals", goalRoutes);

router.use("/debts", debtRoutes);

router.use("/bills", billRoutes);

router.use("/balances", balanceRoutes);

router.use("/planning", planningRoutes);

// INTELLIGENCE

router.use("/insights", insightRoutes);

router.use("/forecasts", forecastRoutes);

router.use("/external-factors", externalFactorRoutes);

router.use("/scenarios", scenarioRoutes);

router.use("/coach", coachRoutes);

router.use("/statements", statementRoutes);

// SUGGESTIONS

router.use("/suggestions", suggestionRoutes);

// USER ACTIVITY
//
// User-specific behavioural evidence.
//
// Examples:
//
// POST /user-activity
//
// GET /user-activity
//
// GET /user-activity/summary
//
// GET /user-activity/suggestions/:suggestionId

router.use("/user-activity", userActivityRoutes);

// EXPORT

export default router;
