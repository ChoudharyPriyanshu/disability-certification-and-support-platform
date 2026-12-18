/**
 * Bootstrap CLI — create an Admin (Medical Authority) account.
 *
 * Public admin self-registration is disabled. Use this script to create the
 * first admin on a fresh deployment; that admin can then add further admins
 * from the dashboard (Admin → Add Authority Admin).
 *
 * Usage (from the backend folder):
 *   npm run create-admin -- --email cmo@hospital.gov.in --name "Dr. A Sharma" \
 *       --institution "District Medical Board" --designation "Chief Medical Officer"
 *
 * The password is read from the ADMIN_PASSWORD environment variable, or asked for
 * interactively. It is never accepted as a command-line flag, so it does not end
 * up in shell history.
 */
const path = require('path');
const readline = require('readline');
const mongoose = require('mongoose');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const Admin = require('../models/Admin');

const parseArgs = (argv) => {
    const args = {};
    for (let i = 0; i < argv.length; i++) {
        if (argv[i].startsWith('--')) {
            const key = argv[i].slice(2);
            const next = argv[i + 1];
            if (next !== undefined && !next.startsWith('--')) {
                args[key] = next;
                i++;
            } else {
                args[key] = true;
            }
        }
    }
    return args;
};

const ask = (question) => new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    rl.question(question, (answer) => {
        rl.close();
        resolve(answer);
    });
});

// Same strength rules the API enforces for every other account
const validatePassword = (pwd) => {
    if (!pwd || pwd.length < 8) return 'Password must be at least 8 characters';
    if (!/[A-Z]/.test(pwd)) return 'Password must contain at least one uppercase letter';
    if (!/[a-z]/.test(pwd)) return 'Password must contain at least one lowercase letter';
    if (!/\d/.test(pwd)) return 'Password must contain at least one number';
    if (!/[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?`~]/.test(pwd)) return 'Password must contain at least one special character';
    return null;
};

const main = async () => {
    const args = parseArgs(process.argv.slice(2));

    const email = String(args.email || process.env.ADMIN_EMAIL || (await ask('Admin email: '))).trim().toLowerCase();
    const name = String(args.name || process.env.ADMIN_NAME || (await ask('Full name: '))).trim();
    const institution = String(args.institution || process.env.ADMIN_INSTITUTION || (await ask('Institution: '))).trim();
    const designation = String(args.designation || process.env.ADMIN_DESIGNATION || (await ask('Designation: '))).trim();
    const password = process.env.ADMIN_PASSWORD || (await ask('Password (input is visible; or set ADMIN_PASSWORD): '));

    const pwdError = validatePassword(password);
    if (pwdError) {
        console.error(`✗ ${pwdError}`);
        process.exit(1);
    }

    if (!process.env.MONGO_URI) {
        console.error('✗ MONGO_URI is not set in backend/.env');
        process.exit(1);
    }

    await mongoose.connect(process.env.MONGO_URI);

    const existing = await Admin.findOne({ email });
    if (existing) {
        console.error(`✗ An admin with email ${email} already exists. Nothing changed.`);
        await mongoose.disconnect();
        process.exit(1);
    }

    // Model validators enforce name/email/institution/designation formats
    const admin = await Admin.create({ name, email, password, institution, designation });
    console.log(`✓ Admin account created: ${admin.email} (${admin._id})`);

    await mongoose.disconnect();
    process.exit(0);
};

main().catch(async (err) => {
    console.error('✗ Failed to create admin:', err.message);
    try { await mongoose.disconnect(); } catch { /* ignore */ }
    process.exit(1);
});
