/**
 * One-off data migration for the workflow-hardening release.
 *
 *  1. S-8  Backfill User.aadhaarHash (HMAC of the decrypted Aadhaar) and report any
 *          Aadhaar shared by more than one account — those must be resolved by hand.
 *  2. W-5  Backfill Application.isActiveCase and report applicants with more than one
 *          in-progress application (the unique index cannot be built until fixed).
 *  3. Sync the indexes of the changed models.
 *
 * Usage:  npm run migrate            (dry run — reports only)
 *         npm run migrate -- --apply (writes changes and builds indexes)
 *
 * Back up the database before running with --apply.
 */
const path = require('path');
const mongoose = require('mongoose');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const User = require('../models/User');
const Application = require('../models/Application');
const Certificate = require('../models/Certificate');
const { decrypt, hashIdentifier, assertEncryptionConfigured } = require('../utils/encryption');

const APPLY = process.argv.includes('--apply');

const backfillAadhaarHashes = async () => {
    const users = await User.find({ aadhaar: { $exists: true, $nin: [null, ''] } }).select('+aadhaar +aadhaarHash email');
    const seen = new Map();
    const duplicates = [];
    let updated = 0;
    let failed = 0;

    for (const user of users) {
        let hash;
        try {
            hash = hashIdentifier(decrypt(user.aadhaar));
        } catch (err) {
            failed++;
            console.error(`  ✗ User ${user._id}: cannot decrypt Aadhaar (${err.message})`);
            continue;
        }
        if (seen.has(hash)) {
            duplicates.push([seen.get(hash), user._id.toString()]);
            continue; // leave unset — the unique index would reject it
        }
        seen.set(hash, user._id.toString());
        if (user.aadhaarHash !== hash) {
            if (APPLY) await User.updateOne({ _id: user._id }, { $set: { aadhaarHash: hash } });
            updated++;
        }
    }

    console.log(`Aadhaar hashes: ${updated} ${APPLY ? 'written' : 'to write'}, ${failed} undecryptable, ${duplicates.length} duplicate(s)`);
    duplicates.forEach(([a, b]) => console.warn(`  ⚠ Same Aadhaar on users ${a} and ${b} — resolve manually`));
};

const backfillActiveFlags = async () => {
    const inProgress = Application.IN_PROGRESS_STATUSES;
    const dupes = await Application.aggregate([
        { $match: { status: { $in: inProgress } } },
        { $group: { _id: '$applicant', count: { $sum: 1 }, ids: { $push: '$_id' } } },
        { $match: { count: { $gt: 1 } } },
    ]);
    dupes.forEach((d) => console.warn(`  ⚠ Applicant ${d._id} has ${d.count} in-progress applications: ${d.ids.join(', ')} — close all but one`));

    if (APPLY) {
        const off = await Application.updateMany({ status: { $nin: inProgress } }, { $set: { isActiveCase: false } });
        let on = 0;
        const dupeIds = new Set(dupes.flatMap((d) => d.ids.slice(1).map(String)));
        const toFlag = await Application.find({ status: { $in: inProgress } }).select('_id');
        for (const app of toFlag) {
            if (dupeIds.has(app._id.toString())) continue;
            await Application.updateOne({ _id: app._id }, { $set: { isActiveCase: true } });
            on++;
        }
        console.log(`isActiveCase: ${on} set true, ${off.modifiedCount} set false`);
    } else {
        console.log(`isActiveCase: ${dupes.length} applicant(s) with duplicate in-progress applications`);
    }
    return dupes.length;
};

const main = async () => {
    assertEncryptionConfigured();
    await mongoose.connect(process.env.MONGO_URI);
    console.log(APPLY ? 'Applying migration…' : 'Dry run (pass --apply to write changes)…');

    await backfillAadhaarHashes();
    const dupes = await backfillActiveFlags();

    if (APPLY) {
        for (const Model of [User, Application, Certificate]) {
            try {
                await Model.syncIndexes();
                console.log(`✓ Indexes synced for ${Model.modelName}`);
            } catch (err) {
                console.error(`✗ Index sync failed for ${Model.modelName}: ${err.message}`);
            }
        }
    }

    await mongoose.disconnect();
    process.exit(dupes > 0 ? 1 : 0);
};

main().catch(async (err) => {
    console.error('✗ Migration failed:', err.message);
    try { await mongoose.disconnect(); } catch { /* ignore */ }
    process.exit(1);
});
