import merchantRepository from "./merchant.repository.js";

// FORMAT MERCHANT

const mapMerchant = (merchant) => {
  return {
    id: merchant.id,

    name: merchant.name,

    normalizedName: merchant.normalizedName,

    isActive: merchant.isActive,

    defaultCategory: merchant.defaultCategory
      ? {
          id: merchant.defaultCategory.id,

          name: merchant.defaultCategory.name,

          categoryType: merchant.defaultCategory.categoryType,
        }
      : null,

    transactionCount: merchant._count?.transactions ?? 0,

    createdAt: merchant.createdAt,

    updatedAt: merchant.updatedAt,
  };
};

// VALIDATE CATEGORY
//
// Merchant default category must belong to the same
// workspace.
//
// Suggestions will use this when the user accepts:
//
// "Add WeBuyCars and use Automotive as its default
// category."

const validateCategory = async (workspaceId, categoryId) => {
  if (!categoryId) {
    return null;
  }

  const category = await merchantRepository.findCategoryById(
    workspaceId,
    categoryId,
  );

  if (!category) {
    const error = new Error("Category not found.");

    error.statusCode = 404;

    throw error;
  }

  return category;
};

// FIND MERCHANT BY NAME
//
// Important for Suggestions.
//
// The Suggestion Engine may identify:
//
// WEBUY CARS MIDRAND
//
// as:
//
// WeBuyCars
//
// Before offering/performing a CREATE action we need to
// know whether that Merchant already exists.
//
// The Suggestion layer must not access MerchantRepository
// directly.

const findMerchantByName = async (workspaceId, name) => {
  const merchantName = String(name ?? "").trim();

  if (!merchantName) {
    return null;
  }

  const normalizedName = merchantRepository.normalizeMerchantName(merchantName);

  const merchant = await merchantRepository.findByNormalizedName(
    workspaceId,
    normalizedName,
  );

  if (!merchant) {
    return null;
  }

  // Reload through the normal detail query so the response
  // has the same shape as the rest of Merchant Service.
  const detailedMerchant = await merchantRepository.findById(
    workspaceId,
    merchant.id,
  );

  return mapMerchant(detailedMerchant ?? merchant);
};

// CREATE MERCHANT
//
// Standard explicit Merchant creation.
//
// Existing API behaviour remains unchanged:
// duplicate Merchant → 409.

const createMerchant = async (workspaceId, merchantData) => {
  await validateCategory(workspaceId, merchantData.defaultCategoryId);

  const normalizedName = merchantRepository.normalizeMerchantName(
    merchantData.name,
  );

  const existingMerchant = await merchantRepository.findByNormalizedName(
    workspaceId,
    normalizedName,
  );

  if (existingMerchant) {
    const error = new Error("Merchant already exists.");

    error.statusCode = 409;

    throw error;
  }

  const merchant = await merchantRepository.create(workspaceId, merchantData);

  return mapMerchant(merchant);
};

// RESOLVE MERCHANT
//
// This is the important method for Suggestions.
//
// Unlike createMerchant(), this is IDEMPOTENT.
//
// If the Merchant already exists:
// → return the existing Merchant.
//
// If it does not exist:
// → create it.
//
// This supports one-click actions such as:
//
// "WalletWise thinks this is WeBuyCars."
//
// [ Add & Apply ]
//
// The Suggestion Action layer does not need to know
// whether another operation already created the Merchant.

const resolveMerchant = async (
  workspaceId,
  {
    name,

    defaultCategoryId = null,
  },
) => {
  const merchantName = String(name ?? "").trim();

  if (!merchantName) {
    const error = new Error("Merchant name is required.");

    error.statusCode = 400;

    throw error;
  }

  // ====================================================
  // CATEGORY
  // ====================================================

  await validateCategory(workspaceId, defaultCategoryId);

  // ====================================================
  // EXISTING MERCHANT
  // ====================================================

  const existing = await findMerchantByName(workspaceId, merchantName);

  if (existing) {
    return {
      created: false,

      merchant: existing,
    };
  }

  // ====================================================
  // CREATE
  // ====================================================

  const merchant = await merchantRepository.create(workspaceId, {
    name: merchantName,

    defaultCategoryId,
  });

  return {
    created: true,

    merchant: mapMerchant(merchant),
  };
};

// GET ALL MERCHANTS

const getMerchants = async (workspaceId) => {
  const merchants = await merchantRepository.findAll(workspaceId);

  return merchants.map(mapMerchant);
};

// GET ONE MERCHANT

const getMerchant = async (workspaceId, merchantId) => {
  const merchant = await merchantRepository.findById(workspaceId, merchantId);

  if (!merchant) {
    const error = new Error("Merchant not found.");

    error.statusCode = 404;

    throw error;
  }

  return mapMerchant(merchant);
};

// UPDATE MERCHANT

const updateMerchant = async (workspaceId, merchantId, merchantData) => {
  if (merchantData.defaultCategoryId) {
    await validateCategory(workspaceId, merchantData.defaultCategoryId);
  }

  if (merchantData.name) {
    const normalizedName = merchantRepository.normalizeMerchantName(
      merchantData.name,
    );

    const duplicate = await merchantRepository.findByNormalizedName(
      workspaceId,
      normalizedName,
    );

    if (duplicate && duplicate.id !== merchantId) {
      const error = new Error("Merchant already exists.");

      error.statusCode = 409;

      throw error;
    }
  }

  const merchant = await merchantRepository.update(
    workspaceId,
    merchantId,
    merchantData,
  );

  if (!merchant) {
    const error = new Error("Merchant not found.");

    error.statusCode = 404;

    throw error;
  }

  return mapMerchant(merchant);
};

// ARCHIVE MERCHANT

const archiveMerchant = async (workspaceId, merchantId) => {
  const merchant = await merchantRepository.archive(workspaceId, merchantId);

  if (!merchant) {
    const error = new Error("Merchant not found.");

    error.statusCode = 404;

    throw error;
  }

  return mapMerchant(merchant);
};

// EXPORT MERCHANT SERVICE

const merchantService = {
  createMerchant,

  // Used by Suggestions to determine whether a proposed
  // Merchant already exists.
  findMerchantByName,

  // Used by one-click Suggestion actions.
  resolveMerchant,

  getMerchants,

  getMerchant,

  updateMerchant,

  archiveMerchant,
};

export default merchantService;
