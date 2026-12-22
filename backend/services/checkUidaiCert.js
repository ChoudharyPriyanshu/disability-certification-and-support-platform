/**
 * Show the configured UIDAI Offline e-KYC certificate(s) so you can confirm they are
 * UIDAI's and still valid.   Usage: npm run check-uidai-cert
 */
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });
const { describeConfiguration } = require('./aadhaarVerificationService');

const status = describeConfiguration();
for (const c of status.certificates || []) {
    console.log(`\nFile:        ${c.file}`);
    console.log(`Subject:     ${c.subject.replace(/\n/g, ', ')}`);
    console.log(`Issuer:      ${c.issuer.replace(/\n/g, ', ')}`);
    console.log(`Valid:       ${c.validFrom.toISOString().slice(0, 10)} → ${c.validTo.toISOString().slice(0, 10)}${c.expired ? '  ✗ EXPIRED' : '  ✓'}`);
    console.log(`Key:         ${c.keyType}`);
    console.log(`SHA-256 FP:  ${c.fingerprint256}`);
    if (!/uidai|unique identification/i.test(`${c.subject} ${c.issuer}`)) {
        console.warn('  ⚠ Subject/issuer does not mention UIDAI — make sure this file came from uidai.gov.in');
    }
}
console.log(status.available
    ? '\n✓ Aadhaar Offline e-KYC is ENABLED. Restart the backend if it is running.'
    : `\n✗ Aadhaar Offline e-KYC is DISABLED: ${status.reason}`);
process.exit(status.available ? 0 : 1);
