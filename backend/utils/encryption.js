const crypto = require('crypto');

/**
 * Field-level encryption for sensitive values (Aadhaar, doctor licence numbers).
 *
 * Format (v2):  "v2:<iv hex>:<auth tag hex>:<ciphertext base64>"
 *   - AES-256-GCM (authenticated: tampered ciphertext fails to decrypt)
 *   - a fresh random 12-byte IV for every value (same input ≠ same output)
 *   - key from ENCRYPTION_KEY: exactly 64 hex chars (32 bytes). No built-in fallback.
 *
 * Legacy values (no "v2:" prefix) were produced by CryptoJS AES-CBC with a static IV.
 * They can still be decrypted if the old LEGACY_AES_SECRET_KEY / LEGACY_AES_IV
 * (formerly AES_SECRET_KEY / AES_IV) are set; run `npm run reencrypt` to migrate them.
 *
 * Generate a key with:
 *   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
 */
const ALGORITHM = 'aes-256-gcm';
const VERSION_PREFIX = 'v2';

const loadKey = () => {
    const hex = (process.env.ENCRYPTION_KEY || '').trim();
    if (!/^[0-9a-fA-F]{64}$/.test(hex)) {
        throw new Error(
            'ENCRYPTION_KEY must be set to 64 hex characters (32 bytes). Generate one with: ' +
            "node -e \"console.log(require('crypto').randomBytes(32).toString('hex'))\""
        );
    }
    return Buffer.from(hex, 'hex');
};

let cachedKey = null;
const getKey = () => {
    if (!cachedKey) cachedKey = loadKey();
    return cachedKey;
};

/** Throws if encryption is not correctly configured. Call at startup to fail fast. */
const assertEncryptionConfigured = () => {
    getKey();
};

const isLegacyCiphertext = (value) => typeof value === 'string' && value.length > 0 && !value.startsWith(`${VERSION_PREFIX}:`);

const encrypt = (text) => {
    if (!text) return text;
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv(ALGORITHM, getKey(), iv);
    const ciphertext = Buffer.concat([cipher.update(String(text), 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return `${VERSION_PREFIX}:${iv.toString('hex')}:${tag.toString('hex')}:${ciphertext.toString('base64')}`;
};

const decryptLegacy = (encryptedText) => {
    const legacyKey = process.env.LEGACY_AES_SECRET_KEY || process.env.AES_SECRET_KEY;
    const legacyIv = process.env.LEGACY_AES_IV || process.env.AES_IV;
    if (!legacyKey || !legacyIv) {
        throw new Error('Legacy ciphertext found but LEGACY_AES_SECRET_KEY / LEGACY_AES_IV are not set.');
    }
    // Lazy-load: CryptoJS is only needed to read old data
    const CryptoJS = require('crypto-js');
    const decrypted = CryptoJS.AES.decrypt(encryptedText, CryptoJS.enc.Hex.parse(legacyKey), {
        iv: CryptoJS.enc.Hex.parse(legacyIv),
        mode: CryptoJS.mode.CBC,
        padding: CryptoJS.pad.Pkcs7,
    });
    const plain = decrypted.toString(CryptoJS.enc.Utf8);
    if (!plain) throw new Error('Legacy decryption failed (wrong legacy key/IV?)');
    return plain;
};

const decrypt = (encryptedText) => {
    if (!encryptedText) return encryptedText;
    if (isLegacyCiphertext(encryptedText)) {
        return decryptLegacy(encryptedText);
    }
    const [, ivHex, tagHex, dataB64] = encryptedText.split(':');
    if (!ivHex || !tagHex || !dataB64) {
        throw new Error('Malformed encrypted value');
    }
    const decipher = crypto.createDecipheriv(ALGORITHM, getKey(), Buffer.from(ivHex, 'hex'));
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    return Buffer.concat([decipher.update(Buffer.from(dataB64, 'base64')), decipher.final()]).toString('utf8');
};

/**
 * Keyed, deterministic hash of an identifier (S-8: Aadhaar uniqueness lookups).
 * Encryption uses a random IV, so ciphertexts can't be compared — this HMAC can.
 * Key: IDENTIFIER_HMAC_KEY if set (64 hex chars), otherwise derived from ENCRYPTION_KEY
 * with HKDF. Set IDENTIFIER_HMAC_KEY before ever rotating ENCRYPTION_KEY, or the
 * stored hashes stop matching.
 */
let cachedHmacKey = null;
const getHmacKey = () => {
    if (cachedHmacKey) return cachedHmacKey;
    const explicit = (process.env.IDENTIFIER_HMAC_KEY || '').trim();
    if (explicit) {
        if (!/^[0-9a-fA-F]{64}$/.test(explicit)) throw new Error('IDENTIFIER_HMAC_KEY must be 64 hex characters');
        cachedHmacKey = Buffer.from(explicit, 'hex');
    } else {
        cachedHmacKey = Buffer.from(crypto.hkdfSync('sha256', getKey(), Buffer.alloc(0), Buffer.from('saksham-identifier-hmac-v1'), 32));
    }
    return cachedHmacKey;
};

const hashIdentifier = (value) => {
    if (!value) return undefined;
    return crypto.createHmac('sha256', getHmacKey()).update(String(value).trim()).digest('hex');
};

module.exports = { encrypt, decrypt, isLegacyCiphertext, assertEncryptionConfigured, hashIdentifier };
