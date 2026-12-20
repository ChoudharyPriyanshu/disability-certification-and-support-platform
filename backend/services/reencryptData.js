/**
 * One-off migration: re-encrypt legacy (CryptoJS AES-CBC, static IV) values with the
 * current AES-256-GCM scheme.
 *
 * Requires in backend/.env:
 *   ENCRYPTION_KEY          new 64-hex-char key
 *   LEGACY_AES_SECRET_KEY   the old AES_SECRET_KEY value
 *   LEGACY_AES_IV           the old AES_IV value
 *
 * Usage:  npm run reencrypt            (dry run — reports what would change)
 *         npm run reencrypt -- --apply (writes the changes)
 *
 * Back up the database before running with --apply.
 */
const path = require('path');
const mongoose = require('mongoose');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const User = require('../models/User');
const Doctor = require('../models/Doctor');
const { encrypt, decrypt, isLegacyCiphertext, assertEncryptionConfigured } = require('../utils/encryption');

const APPLY = process.argv.includes('--apply');

const migrateField = async (Model, field, label) => {
    const docs = await Model.find({ [field]: { $exists: true, $nin: [null, ''] } }).select(`+${field}`);
    let migrated = 0;
    let failed = 0;

    for (const doc of docs) {
        const value = doc[field];
        if (!isLegacyCiphertext(value)) continue;
        try {
            const plain = decrypt(value);
            if (APPLY) {
                // updateOne avoids re-running unrelated save hooks/validators
                await Model.updateOne({ _id: doc._id }, { $set: { [field]: encrypt(plain) } });
            }
            migrated++;
        } catch (err) {
            failed++;
            console.error(`  ✗ ${label} ${doc._id}: ${err.message}`);
        }
    }
    console.log(`${label}.${field}: ${migrated} legacy value(s) ${APPLY ? 're-encrypted' : 'would be re-encrypted'}, ${failed} failed`);
    return failed;
};

const main = async () => {
    assertEncryptionConfigured();
    await mongoose.connect(process.env.MONGO_URI);
    console.log(APPLY ? 'Applying re-encryption…' : 'Dry run (pass --apply to write changes)…');

    let failures = 0;
    failures += await migrateField(User, 'aadhaar', 'User');
    failures += await migrateField(Doctor, 'licenseNumber', 'Doctor');

    await mongoose.disconnect();
    process.exit(failures > 0 ? 1 : 0);
};

main().catch(async (err) => {
    console.error('✗ Re-encryption failed:', err.message);
    try { await mongoose.disconnect(); } catch { /* ignore */ }
    process.exit(1);
});
