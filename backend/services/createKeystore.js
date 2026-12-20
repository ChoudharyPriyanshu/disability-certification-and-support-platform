/**
 * Convert the issuer wallet's raw private key into an encrypted JSON keystore,
 * so the key no longer has to sit in plain text in .env.
 *
 * Usage (from backend/):
 *   KEYSTORE_PASSWORD='long passphrase' npm run create-keystore -- --out ./secrets/issuer-keystore.json
 *
 * The private key is read from PRIVATE_KEY (env/.env). The password comes from
 * KEYSTORE_PASSWORD, or is asked for interactively. Afterwards set in .env:
 *   ISSUER_KEYSTORE_PATH=./secrets/issuer-keystore.json
 *   ISSUER_KEYSTORE_PASSWORD_FILE=/path/to/password-file   (outside the repo)
 * and REMOVE PRIVATE_KEY from .env.
 */
const fs = require('fs');
const path = require('path');
const readline = require('readline');
const { ethers } = require('ethers');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const ask = (question) => new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    rl.question(question, (answer) => { rl.close(); resolve(answer); });
});

const main = async () => {
    const outIdx = process.argv.indexOf('--out');
    const outPath = path.resolve(outIdx > -1 ? process.argv[outIdx + 1] : path.join(__dirname, '..', 'secrets', 'issuer-keystore.json'));

    const privateKey = process.env.PRIVATE_KEY;
    if (!privateKey || !privateKey.startsWith('0x') || privateKey.length !== 66) {
        throw new Error('PRIVATE_KEY must be set (0x + 64 hex chars) to create the keystore.');
    }
    if (fs.existsSync(outPath)) {
        throw new Error(`${outPath} already exists — refusing to overwrite.`);
    }

    const password = process.env.KEYSTORE_PASSWORD || (await ask('Keystore password (min 12 chars; input is visible): '));
    if (!password || password.length < 12) {
        throw new Error('Keystore password must be at least 12 characters.');
    }

    const wallet = new ethers.Wallet(privateKey);
    console.log(`Encrypting key for ${wallet.address} (this takes a few seconds)…`);
    const json = await wallet.encrypt(password);

    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, json, { mode: 0o600 });
    console.log(`✓ Keystore written to ${outPath}`);
    console.log('Next: set ISSUER_KEYSTORE_PATH and ISSUER_KEYSTORE_PASSWORD_FILE in .env, then delete PRIVATE_KEY from .env.');
};

main().catch((err) => {
    console.error('✗', err.message);
    process.exit(1);
});
