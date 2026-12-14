import crypto from "node:crypto";

import prisma from "../../config/database.js";

// CONSTANTS

const MFA_TYPE = "TOTP";

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

const TOTP_DIGITS = 6;

const TOTP_PERIOD_SECONDS = 30;

const TOTP_WINDOW = 1;

const MFA_ENCRYPTION_VERSION = "v2";

// ERROR

const createMfaError = (
  message,
  { statusCode = 400, code = "MFA_ERROR" } = {},
) => {
  const error = new Error(message);

  error.statusCode = statusCode;
  error.code = code;

  return error;
};

// CONFIGURATION

const getEncryptionKey = () => {
  const encoded = String(process.env.MFA_ENCRYPTION_KEY ?? "").trim();

  if (!encoded) {
    throw createMfaError("MFA encryption key is not configured.", {
      statusCode: 500,
      code: "MFA_CONFIGURATION_ERROR",
    });
  }

  const key = Buffer.from(encoded, "base64url");

  if (key.length !== 32) {
    throw createMfaError(
      "MFA encryption key must decode to exactly 32 bytes.",
      {
        statusCode: 500,
        code: "MFA_CONFIGURATION_ERROR",
      },
    );
  }

  return key;
};

const getIssuer = () => {
  return String(process.env.MFA_ISSUER ?? "WalletWise").trim() || "WalletWise";
};

// AUTHENTICATED ENCRYPTION CONTEXT
//
// New MFA ciphertext is cryptographically bound to:
//
// userId
// credential type
//
// This prevents copying one user's encrypted TOTP secret
// into another user's database row and successfully
// decrypting it there.

const buildEncryptionContext = ({ userId, type = MFA_TYPE }) => {
  if (!userId) {
    throw createMfaError("User ID is required for MFA encryption.", {
      statusCode: 500,
      code: "MFA_ENCRYPTION_CONTEXT_INVALID",
    });
  }

  return Buffer.from(`walletwise:mfa:${userId}:${type}`, "utf8");
};

// BASE32 ENCODE

const base32Encode = (buffer) => {
  let bits = 0;
  let value = 0;
  let output = "";

  for (const byte of buffer) {
    value = (value << 8) | byte;

    bits += 8;

    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >> (bits - 5)) & 31];

      bits -= 5;
    }
  }

  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }

  return output;
};

// BASE32 DECODE

const base32Decode = (value) => {
  const normalized = String(value ?? "")
    .toUpperCase()
    .replace(/=/g, "")
    .replace(/\s+/g, "");

  if (!normalized) {
    throw createMfaError("MFA secret is invalid.", {
      statusCode: 500,
      code: "INVALID_MFA_SECRET",
    });
  }

  let bits = 0;
  let accumulator = 0;

  const bytes = [];

  for (const character of normalized) {
    const index = BASE32_ALPHABET.indexOf(character);

    if (index === -1) {
      throw createMfaError("MFA secret is invalid.", {
        statusCode: 500,
        code: "INVALID_MFA_SECRET",
      });
    }

    accumulator = (accumulator << 5) | index;

    bits += 5;

    if (bits >= 8) {
      bytes.push((accumulator >> (bits - 8)) & 0xff);

      bits -= 8;
    }
  }

  return Buffer.from(bytes);
};

// ENCRYPT SECRET
//
// AES-256-GCM
//
// New format:
//
// v2.iv.authTag.ciphertext
//
// AAD:
//
// walletwise:mfa:<userId>:TOTP

const encryptSecret = ({ secret, userId, type = MFA_TYPE }) => {
  if (!secret || typeof secret !== "string") {
    throw createMfaError("MFA secret is required.", {
      statusCode: 500,
      code: "MFA_SECRET_REQUIRED",
    });
  }

  const key = getEncryptionKey();

  const iv = crypto.randomBytes(12);

  const context = buildEncryptionContext({
    userId,
    type,
  });

  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);

  cipher.setAAD(context);

  const encrypted = Buffer.concat([
    cipher.update(secret, "utf8"),

    cipher.final(),
  ]);

  const authTag = cipher.getAuthTag();

  return [
    MFA_ENCRYPTION_VERSION,

    iv.toString("base64url"),

    authTag.toString("base64url"),

    encrypted.toString("base64url"),
  ].join(".");
};

// LEGACY ENCRYPTION CHECK
//
// Original WalletWise format:
//
// iv.authTag.ciphertext
//
// Keep support so existing credentials are not broken.
//
// Successful use upgrades the secret to v2.

const isLegacyEncryptedSecret = (value) => {
  const parts = String(value ?? "").split(".");

  return parts.length === 3;
};

// DECRYPT SECRET

const decryptSecret = ({ encryptedValue, userId, type = MFA_TYPE }) => {
  const parts = String(encryptedValue ?? "").split(".");

  try {
    const key = getEncryptionKey();

    // ==================================================
    // VERSION 2
    // ==================================================

    if (parts.length === 4 && parts[0] === MFA_ENCRYPTION_VERSION) {
      const [, ivValue, authTagValue, encryptedData] = parts;

      const decipher = crypto.createDecipheriv(
        "aes-256-gcm",

        key,

        Buffer.from(ivValue, "base64url"),
      );

      decipher.setAAD(
        buildEncryptionContext({
          userId,
          type,
        }),
      );

      decipher.setAuthTag(Buffer.from(authTagValue, "base64url"));

      const decrypted = Buffer.concat([
        decipher.update(Buffer.from(encryptedData, "base64url")),

        decipher.final(),
      ]);

      return decrypted.toString("utf8");
    }

    // ==================================================
    // LEGACY VERSION
    //
    // No AAD existed in the original WalletWise format.
    // ==================================================

    if (parts.length === 3) {
      const [ivValue, authTagValue, encryptedData] = parts;

      const decipher = crypto.createDecipheriv(
        "aes-256-gcm",

        key,

        Buffer.from(ivValue, "base64url"),
      );

      decipher.setAuthTag(Buffer.from(authTagValue, "base64url"));

      const decrypted = Buffer.concat([
        decipher.update(Buffer.from(encryptedData, "base64url")),

        decipher.final(),
      ]);

      return decrypted.toString("utf8");
    }

    throw new Error("Unsupported MFA encryption format.");
  } catch {
    throw createMfaError("Stored MFA credential could not be decrypted.", {
      statusCode: 500,
      code: "MFA_CREDENTIAL_INVALID",
    });
  }
};

// HOTP

const generateHotp = (secret, counter) => {
  const secretBuffer = base32Decode(secret);

  const counterBuffer = Buffer.alloc(8);

  counterBuffer.writeBigUInt64BE(BigInt(counter));

  const digest = crypto
    .createHmac("sha1", secretBuffer)
    .update(counterBuffer)
    .digest();

  const offset = digest[digest.length - 1] & 0x0f;

  const binary =
    ((digest[offset] & 0x7f) << 24) |
    (digest[offset + 1] << 16) |
    (digest[offset + 2] << 8) |
    digest[offset + 3];

  const code = binary % 10 ** TOTP_DIGITS;

  return String(code).padStart(TOTP_DIGITS, "0");
};

// TOTP

const generateTotp = (secret, timestamp = Date.now()) => {
  const counter = Math.floor(timestamp / 1000 / TOTP_PERIOD_SECONDS);

  return generateHotp(secret, counter);
};

// VERIFY TOTP
//
// TOTP_WINDOW = 1 means:
//
// previous 30-second period
// current period
// next 30-second period
//
// This tolerates minor clock drift.

const verifyTotpCode = ({ secret, code, window = TOTP_WINDOW }) => {
  const normalizedCode = String(code ?? "").trim();

  if (!/^\d{6}$/.test(normalizedCode)) {
    return false;
  }

  const suppliedBuffer = Buffer.from(normalizedCode, "utf8");

  const now = Date.now();

  for (let offset = -window; offset <= window; offset += 1) {
    const expected = generateTotp(
      secret,

      now + offset * TOTP_PERIOD_SECONDS * 1000,
    );

    const expectedBuffer = Buffer.from(expected, "utf8");

    if (
      expectedBuffer.length === suppliedBuffer.length &&
      crypto.timingSafeEqual(expectedBuffer, suppliedBuffer)
    ) {
      return true;
    }
  }

  return false;
};

// FIND TOTP CREDENTIAL

const findTotpCredential = async (userId) => {
  if (!userId) {
    throw createMfaError("User ID is required.", {
      statusCode: 400,
      code: "MFA_USER_REQUIRED",
    });
  }

  return prisma.mfaCredential.findUnique({
    where: {
      userId_type: {
        userId,

        type: MFA_TYPE,
      },
    },
  });
};

// UPGRADE LEGACY SECRET
//
// Called after a legacy secret has been successfully
// decrypted/verified.
//
// This gradually migrates existing credentials to v2.

const upgradeLegacySecret = async ({ credential, userId, secret }) => {
  if (!credential || !isLegacyEncryptedSecret(credential.secretEncrypted)) {
    return;
  }

  const secretEncrypted = encryptSecret({
    secret,
    userId,

    type: credential.type ?? MFA_TYPE,
  });

  await prisma.mfaCredential.update({
    where: {
      id: credential.id,
    },

    data: {
      secretEncrypted,
    },
  });
};

// STATUS

const getStatus = async ({ userId }) => {
  const credential = await findTotpCredential(userId);

  const configured = Boolean(credential && !credential.revokedAt);

  const enabled = Boolean(configured && credential.enabledAt);

  return {
    configured,

    enabled,

    type: configured ? MFA_TYPE : null,

    verifiedAt: configured ? (credential?.verifiedAt ?? null) : null,

    enabledAt: enabled ? credential.enabledAt : null,
  };
};

// SETUP TOTP
//
// The raw secret is returned ONLY during initial setup.
//
// Database stores encrypted secret material only.

const setupTotp = async ({ userId, email }) => {
  if (!userId || !email) {
    throw createMfaError("User information is required for MFA setup.", {
      code: "MFA_USER_REQUIRED",
    });
  }

  const existing = await findTotpCredential(userId);

  if (existing?.enabledAt && !existing.revokedAt) {
    throw createMfaError("MFA is already enabled.", {
      statusCode: 409,
      code: "MFA_ALREADY_ENABLED",
    });
  }

  const secret = base32Encode(crypto.randomBytes(20));

  const secretEncrypted = encryptSecret({
    secret,
    userId,
    type: MFA_TYPE,
  });

  await prisma.mfaCredential.upsert({
    where: {
      userId_type: {
        userId,

        type: MFA_TYPE,
      },
    },

    create: {
      userId,

      type: MFA_TYPE,

      secretEncrypted,

      verifiedAt: null,

      enabledAt: null,

      revokedAt: null,
    },

    update: {
      secretEncrypted,

      verifiedAt: null,

      enabledAt: null,

      revokedAt: null,
    },
  });

  const issuer = getIssuer();

  const normalizedEmail = String(email).trim().toLowerCase();

  const label = `${issuer}:${normalizedEmail}`;

  const otpauthUri = [
    "otpauth://totp/",

    encodeURIComponent(label),

    "?secret=",

    encodeURIComponent(secret),

    "&issuer=",

    encodeURIComponent(issuer),

    "&algorithm=SHA1",

    `&digits=${TOTP_DIGITS}`,

    `&period=${TOTP_PERIOD_SECONDS}`,
  ].join("");

  return {
    type: MFA_TYPE,

    secret,

    otpauthUri,

    digits: TOTP_DIGITS,

    periodSeconds: TOTP_PERIOD_SECONDS,

    issuer,
  };
};

// VERIFY INITIAL SETUP

const verifySetup = async ({ userId, code }) => {
  const credential = await findTotpCredential(userId);

  if (!credential || credential.revokedAt) {
    throw createMfaError("MFA setup has not been started.", {
      statusCode: 404,
      code: "MFA_NOT_CONFIGURED",
    });
  }

  if (credential.enabledAt) {
    return {
      enabled: true,

      alreadyEnabled: true,

      enabledAt: credential.enabledAt,
    };
  }

  const secret = decryptSecret({
    encryptedValue: credential.secretEncrypted,

    userId,

    type: credential.type,
  });

  const valid = verifyTotpCode({
    secret,
    code,
  });

  if (!valid) {
    throw createMfaError("Invalid MFA code.", {
      statusCode: 401,
      code: "INVALID_MFA_CODE",
    });
  }

  const now = new Date();

  let secretEncrypted = credential.secretEncrypted;

  if (isLegacyEncryptedSecret(credential.secretEncrypted)) {
    secretEncrypted = encryptSecret({
      secret,
      userId,

      type: credential.type ?? MFA_TYPE,
    });
  }

  await prisma.mfaCredential.update({
    where: {
      id: credential.id,
    },

    data: {
      secretEncrypted,

      verifiedAt: now,

      enabledAt: now,

      revokedAt: null,
    },
  });

  return {
    enabled: true,

    alreadyEnabled: false,

    enabledAt: now,
  };
};

// VERIFY ACTIVE MFA

const verify = async ({ userId, code }) => {
  const credential = await findTotpCredential(userId);

  if (!credential || !credential.enabledAt || credential.revokedAt) {
    throw createMfaError("MFA is not enabled.", {
      statusCode: 409,
      code: "MFA_NOT_ENABLED",
    });
  }

  const secret = decryptSecret({
    encryptedValue: credential.secretEncrypted,

    userId,

    type: credential.type,
  });

  const valid = verifyTotpCode({
    secret,
    code,
  });

  if (valid && isLegacyEncryptedSecret(credential.secretEncrypted)) {
    await upgradeLegacySecret({
      credential,
      userId,
      secret,
    });
  }

  return {
    valid,
  };
};

// REQUIRE VALID CODE

const requireValidCode = async ({ userId, code }) => {
  const result = await verify({
    userId,
    code,
  });

  if (!result.valid) {
    throw createMfaError("Invalid MFA code.", {
      statusCode: 401,
      code: "INVALID_MFA_CODE",
    });
  }

  return {
    valid: true,
  };
};

// DISABLE MFA
//
// Requires a currently valid TOTP code.

const disable = async ({ userId, code }) => {
  await requireValidCode({
    userId,
    code,
  });

  const credential = await findTotpCredential(userId);

  if (!credential) {
    throw createMfaError("MFA is not configured.", {
      statusCode: 404,
      code: "MFA_NOT_CONFIGURED",
    });
  }

  const now = new Date();

  await prisma.mfaCredential.update({
    where: {
      id: credential.id,
    },

    data: {
      enabledAt: null,

      revokedAt: now,
    },
  });

  return {
    disabled: true,

    disabledAt: now,
  };
};

// EXPORT

const mfaService = {
  getStatus,

  setupTotp,

  verifySetup,

  verify,

  requireValidCode,

  disable,
};

export default mfaService;
