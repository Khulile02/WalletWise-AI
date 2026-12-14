// ======================================================
// WALLETWISE STATEMENT RULES
// ======================================================
//
// Deterministic transaction-description classification.
//
// IMPORTANT:
//
// 1. Specific merchants must come before generic ones.
//    Example: Uber Eats before Uber.
//
// 2. Rules are directional.
//    Expense categories are never assigned to inflows
//    simply because a merchant name matches.
//
// 3. Only descriptions we can reliably identify are
//    classified automatically.
//
// 4. Structural transaction flags are independent of
//    category classification.
//
// 5. These rules do not create Merchants or Categories.
//    The Statement Service resolves categories against
//    active categories in the current workspace.
//
// 6. AI handles remaining unknown transactions.
// ======================================================

export const STATEMENT_RULES = [
  // ====================================================
  // GROCERIES
  // ====================================================

  {
    merchantName: "Checkers",
    categoryName: "Groceries",
    directions: ["OUTFLOW"],
    confidence: 0.99,
    patterns: [/\bCHECKERS\b/i, /\bCHECKERS\s+HYPER\b/i],
  },

  {
    merchantName: "Shoprite",
    categoryName: "Groceries",
    directions: ["OUTFLOW"],
    confidence: 0.99,
    patterns: [/\bSHOPRITE\b/i],
  },

  {
    merchantName: "Pick n Pay",
    categoryName: "Groceries",
    directions: ["OUTFLOW"],
    confidence: 0.98,
    patterns: [/\bPICK\s*N\s*PAY\b/i, /\bPICKNPAY\b/i, /\bPNP\b/i],
  },

  {
    merchantName: "Woolworths",
    categoryName: "Groceries",
    directions: ["OUTFLOW"],
    confidence: 0.96,
    patterns: [/\bWOOLWORTHS\b/i, /\bWOOLWORTH\b/i, /\bWOOLIES\b/i],
  },

  {
    merchantName: "SPAR",
    categoryName: "Groceries",
    directions: ["OUTFLOW"],
    confidence: 0.96,
    patterns: [/\bSPAR\b/i],
  },

  // ====================================================
  // NEW: CLEANING SUPPLIES
  //
  // Test classification:
  // Groceries / household purchases.
  //
  // Not treated as a named merchant.
  // ====================================================

  {
    categoryName: "Groceries",
    directions: ["OUTFLOW"],
    confidence: 0.94,
    patterns: [/\bCLEANING\s+SUPPLIES\b/i],
  },

  // ====================================================
  // FUEL
  // ====================================================

  {
    merchantName: "Engen",
    categoryName: "Fuel",
    directions: ["OUTFLOW"],
    confidence: 0.99,
    patterns: [/\bENGEN\b/i],
  },

  {
    merchantName: "Shell",
    categoryName: "Fuel",
    directions: ["OUTFLOW"],
    confidence: 0.99,
    patterns: [/\bSHELL\b/i],
  },

  {
    merchantName: "BP",
    categoryName: "Fuel",
    directions: ["OUTFLOW"],
    confidence: 0.95,
    patterns: [/\bBP\b/i],
  },

  {
    merchantName: "Sasol",
    categoryName: "Fuel",
    directions: ["OUTFLOW"],
    confidence: 0.99,
    patterns: [/\bSASOL\b/i],
  },

  {
    merchantName: "TotalEnergies",
    categoryName: "Fuel",
    directions: ["OUTFLOW"],
    confidence: 0.98,
    patterns: [
      /\bTOTALENERGIES\b/i,
      /\bTOTAL\s+ENERGIES\b/i,
      /\bTOTAL\s+GARAGE\b/i,
    ],
  },

  // ====================================================
  // DINING & TAKEAWAYS
  //
  // Uber Eats must be checked before Uber transport.
  // ====================================================

  {
    merchantName: "Uber Eats",
    categoryName: "Dining & Takeaways",
    directions: ["OUTFLOW"],
    confidence: 0.99,
    patterns: [/\bUBER\s*EATS\b/i, /\bUBEREATS\b/i],
  },

  {
    merchantName: "McDonald's",
    categoryName: "Dining & Takeaways",
    directions: ["OUTFLOW"],
    confidence: 0.98,
    patterns: [/\bMCDONALD'?S\b/i, /\bMCDONLDS\b/i, /\bMCDONALD\b/i],
  },

  {
    merchantName: "Mr D",
    categoryName: "Dining & Takeaways",
    directions: ["OUTFLOW"],
    confidence: 0.98,
    patterns: [/\bMR\s*D\b/i, /\bMRD\b/i],
  },

  {
    merchantName: "Nando's",
    categoryName: "Dining & Takeaways",
    directions: ["OUTFLOW"],
    confidence: 0.98,
    patterns: [/\bNANDO'?S\b/i, /\bNANDOS\b/i],
  },

  {
    merchantName: "KFC",
    categoryName: "Dining & Takeaways",
    directions: ["OUTFLOW"],
    confidence: 0.98,
    patterns: [/\bKFC\b/i],
  },

  {
    merchantName: "Steers",
    categoryName: "Dining & Takeaways",
    directions: ["OUTFLOW"],
    confidence: 0.98,
    patterns: [/\bSTEERS\b/i],
  },

  {
    merchantName: "Debonairs",
    categoryName: "Dining & Takeaways",
    directions: ["OUTFLOW"],
    confidence: 0.98,
    patterns: [/\bDEBONAIRS\b/i],
  },

  // ====================================================
  // NEW: JOZI COFFEE
  //
  // Existing workspace merchant:
  // JOZI COFFEE LAB
  //
  // CSV description:
  // JOZI COFFEE WWQA-202601-0026
  // ====================================================

  {
    merchantName: "JOZI COFFEE LAB",
    categoryName: "Dining & Takeaways",
    directions: ["OUTFLOW"],
    confidence: 0.98,
    patterns: [/\bJOZI\s+COFFEE\b/i],
  },

  // ====================================================
  // TRANSPORT
  //
  // Keep after Uber Eats.
  // ====================================================

  {
    merchantName: "Uber",
    categoryName: "Transport",
    directions: ["OUTFLOW"],
    confidence: 0.99,
    patterns: [/\bUBER\b/i, /\bUBER\s*TRIP\b/i],
  },

  {
    merchantName: "Bolt",
    categoryName: "Transport",
    directions: ["OUTFLOW"],
    confidence: 0.99,
    patterns: [/\bBOLT\b/i],
  },

  // ====================================================
  // NEW: PARKING MIDRAND
  //
  // Parking is an expense, not a transfer.
  // ====================================================

  {
    categoryName: "Transport",
    directions: ["OUTFLOW"],
    confidence: 0.96,
    patterns: [/\bPARKING\s+MIDRAND\b/i],
  },

  // ====================================================
  // SUBSCRIPTIONS
  // ====================================================

  {
    merchantName: "Netflix",
    categoryName: "Subscriptions",
    directions: ["OUTFLOW"],
    confidence: 0.99,
    patterns: [/\bNETFLIX\b/i],
  },

  {
    merchantName: "Spotify",
    categoryName: "Subscriptions",
    directions: ["OUTFLOW"],
    confidence: 0.99,
    patterns: [/\bSPOTIFY\b/i],
  },

  {
    merchantName: "Showmax",
    categoryName: "Subscriptions",
    directions: ["OUTFLOW"],
    confidence: 0.99,
    patterns: [/\bSHOWMAX\b/i],
  },

  {
    merchantName: "DStv",
    categoryName: "Subscriptions",
    directions: ["OUTFLOW"],
    confidence: 0.98,
    patterns: [/\bDSTV\b/i, /\bMULTICHOICE\b/i],
  },

  {
    merchantName: "YouTube",
    categoryName: "Subscriptions",
    directions: ["OUTFLOW"],
    confidence: 0.95,
    patterns: [/\bYOUTUBE\b/i, /\bGOOGLE\s*YOUTUBE\b/i],
  },

  // ====================================================
  // UTILITIES
  // ====================================================

  {
    merchantName: "Eskom",
    categoryName: "Utilities",
    directions: ["OUTFLOW"],
    confidence: 0.99,
    patterns: [/\bESKOM\b/i],
  },

  {
    merchantName: "City Power",
    categoryName: "Utilities",
    directions: ["OUTFLOW"],
    confidence: 0.99,
    patterns: [/\bCITY\s*POWER\b/i],
  },

  // ====================================================
  // PREPAID ELECTRICITY
  //
  // Supports both word orders:
  //
  // PREPAID ELECTRICITY
  // ELECTRICITY PREPAID
  // ====================================================

  {
    merchantName: "Prepaid Electricity",
    categoryName: "Utilities",
    directions: ["OUTFLOW"],
    confidence: 0.96,
    patterns: [
      /\bPREPAID\s+ELECTRICITY\b/i,
      /\bELECTRICITY\s+PREPAID\b/i,
      /\bELECTRICITY\s+TOKEN\b/i,
    ],
  },

  // ====================================================
  // NEW: WATER UTILITIES
  // ====================================================

  {
    categoryName: "Utilities",
    directions: ["OUTFLOW"],
    confidence: 0.96,
    patterns: [/\bWATER\s+UTILITIES\b/i],
  },

  // ====================================================
  // HEALTHCARE
  // ====================================================

  {
    merchantName: "Clicks",
    categoryName: "Healthcare",
    directions: ["OUTFLOW"],
    confidence: 0.9,
    patterns: [/\bCLICKS\b/i],
  },

  {
    merchantName: "Dis-Chem",
    categoryName: "Healthcare",
    directions: ["OUTFLOW"],
    confidence: 0.95,
    patterns: [/\bDIS[\s-]?CHEM\b/i, /\bDISCHEM\b/i],
  },

  {
    merchantName: "Netcare",
    categoryName: "Healthcare",
    directions: ["OUTFLOW"],
    confidence: 0.98,
    patterns: [/\bNETCARE\b/i],
  },

  // ====================================================
  // NEW: DENTAL CLINIC
  // ====================================================

  {
    categoryName: "Healthcare",
    directions: ["OUTFLOW"],
    confidence: 0.96,
    patterns: [/\bDENTAL\s+CLINIC\b/i],
  },

  // ====================================================
  // SHOPPING
  // ====================================================

  {
    merchantName: "Takealot",
    categoryName: "Shopping",
    directions: ["OUTFLOW"],
    confidence: 0.98,
    patterns: [/\bTAKEALOT\b/i, /\bTAKEALT\b/i, /\bTAKEALOT\.?COM\b/i],
  },

  {
    merchantName: "Amazon",
    categoryName: "Shopping",
    directions: ["OUTFLOW"],
    confidence: 0.92,
    patterns: [/\bAMAZON\b/i, /\bAMZN\b/i],
  },

  // ====================================================
  // HOME MAINTENANCE & REPAIRS
  // ====================================================

  // NEW: BUILDERS WAREHOUSE

  {
    merchantName: "Builders Warehouse",
    categoryName: "Home Maintenance & Repairs",
    directions: ["OUTFLOW"],
    confidence: 0.98,
    patterns: [/\bBUILDERS\s+WAREHOUSE\b/i],
  },

  // NEW: HOME REPAIRS

  {
    categoryName: "Home Maintenance & Repairs",
    directions: ["OUTFLOW"],
    confidence: 0.96,
    patterns: [/\bHOME\s+REPAIRS?\b/i],
  },

  // ====================================================
  // ENTERTAINMENT
  // ====================================================

  // NEW: EVENT TICKETS

  {
    categoryName: "Entertainment",
    directions: ["OUTFLOW"],
    confidence: 0.96,
    patterns: [/\bEVENT\s+TICKETS\b/i],
  },

  // NEW: CINEMA TICKETS

  {
    categoryName: "Entertainment",
    directions: ["OUTFLOW"],
    confidence: 0.96,
    patterns: [/\bCINEMA\s+TICKETS\b/i],
  },

  // NEW: STREAMING RENTAL
  //
  // A one-time rental is treated as Entertainment,
  // rather than a recurring Subscription.

  {
    categoryName: "Entertainment",
    directions: ["OUTFLOW"],
    confidence: 0.94,
    patterns: [/\bSTREAMING\s+RENTAL\b/i],
  },

  // ====================================================
  // INCOME
  // ====================================================

  {
    merchantName: "Salary",
    categoryName: "Salary",
    directions: ["INFLOW"],
    confidence: 0.92,
    patterns: [/\bSALARY\b/i, /\bPAYROLL\b/i, /\bWAGES\b/i],
  },
];

// ======================================================
// STRUCTURAL TRANSACTION HINTS
//
// These do not assign categories.
//
// They identify financial transactions that require
// special treatment or explicit confirmation.
// ======================================================

// ======================================================
// TRANSFERS
// ======================================================

export const TRANSFER_PATTERNS = [
  /\bTRANSFER\b/i,
  /\bINTERNAL\s+TRANSFER\b/i,
  /\bOWN\s+ACCOUNT\b/i,
  /\bOWN\s+ACC\b/i,
  /\bACCOUNT\s+TRANSFER\b/i,
  /\bTRF\b/i,
];

// ======================================================
// CREDIT CARD PAYMENTS
// ======================================================

export const CARD_PAYMENT_PATTERNS = [
  /\bCREDIT\s+CARD\s+PAYMENT\b/i,
  /\bCARD\s+PAYMENT\b/i,
  /\bCC\s+PAYMENT\b/i,
];

// ======================================================
// REFUNDS
//
// IMPORTANT:
//
// These patterns remain unchanged.
//
// A Takealot refund must not be categorised as
// an ordinary Shopping expense.
//
// Structural review is enforced by the Statement
// Service and Approval Service.
// ======================================================

export const REFUND_PATTERNS = [/\bREFUND\b/i, /\bREFUNDED\b/i];

// ======================================================
// REVERSALS
// ======================================================

export const REVERSAL_PATTERNS = [
  /\bREVERSAL\b/i,
  /\bREVERSED\b/i,
  /\bTRANSACTION\s+REVERSAL\b/i,
];
