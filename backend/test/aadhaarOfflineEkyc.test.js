/**
 * Tests for services/aadhaarVerificationService.js
 *
 * Real UIDAI files cannot be used in tests (they contain real Aadhaar data), so this test
 * generates a THROWAWAY RSA key + self-signed certificate at runtime (requires `openssl`
 * on PATH), signs sample XML in the UIDAI OfflinePaperlessKyc structure, and encrypts it
 * into a Share-Code-protected ZIP. That certificate is trusted ONLY inside this process.
 * Nothing here is shipped, and production trusts only the UIDAI certificate configured in
 * UIDAI_OFFLINE_EKYC_CERT_PATHS.
 *
 * Run:  node test/aadhaarOfflineEkyc.test.js
 */
const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { SignedXml } = require('xml-crypto');
const zip = require('@zip.js/zip.js');

zip.configure({ useWebWorkers: false });

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ekyc-test-'));

const makeKeyPair = (name) => {
    const key = path.join(tmp, `${name}.key`);
    const cert = path.join(tmp, `${name}.cer`);
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', cert,
        '-days', '30', '-subj', `/CN=${name}`], { stdio: 'ignore' });
    return { key: fs.readFileSync(key, 'utf8'), certPem: fs.readFileSync(cert, 'utf8'), certPath: cert };
};

const pad = (n, w = 2) => String(n).padStart(w, '0');
const istStamp = (date) => {
    const d = new Date(date.getTime() + 5.5 * 3600 * 1000); // shift to IST, read UTC fields
    return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}${pad(d.getUTCMilliseconds(), 3)}`;
};

const SHARE_CODE = '4821';
const LAST4 = '9137';
const MOBILE = '9876543210';

const hashN = (value, n) => {
    let h = value;
    for (let i = 0; i < (n <= 1 ? 1 : n); i++) h = crypto.createHash('sha256').update(h).digest('hex');
    return h;
};

// Minimal JPEG-shaped bytes (SOI marker … EOI marker) standing in for a UIDAI photograph
const FAKE_JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 7), Buffer.from([0xff, 0xd9])]);

const buildXml = ({ generatedAt = new Date(), name = 'Asha Kumari', dob = '15-08-1990', pht = 'AAAA' } = {}) =>
    `<?xml version="1.0" encoding="UTF-8"?><OfflinePaperlessKyc referenceId="${LAST4}${istStamp(generatedAt)}">` +
    `<UidData><Poi dob="${dob}" e="" gender="F" m="${hashN(MOBILE + SHARE_CODE, 7)}" name="${name}"/>` +
    '<Poa careof="D/O: Ram Kumar" country="India" dist="Lucknow" house="12B" landmark="Near Park" loc="Gomti Nagar" pc="226010" po="Gomti Nagar" state="Uttar Pradesh" street="Sector 4" subdist="Lucknow" vtc="Lucknow"/>' +
    `<Pht>${pht}</Pht></UidData></OfflinePaperlessKyc>`;

const sign = (xml, { key, certPem }, algorithm = 'http://www.w3.org/2001/04/xmldsig-more#rsa-sha256', withKeyInfo = false) => {
    const sig = new SignedXml({
        privateKey: key,
        publicCert: withKeyInfo ? certPem : undefined,
        signatureAlgorithm: algorithm,
        canonicalizationAlgorithm: 'http://www.w3.org/TR/2001/REC-xml-c14n-20010315',
    });
    sig.addReference({
        xpath: '/*',
        transforms: ['http://www.w3.org/2000/09/xmldsig#enveloped-signature'],
        digestAlgorithm: 'http://www.w3.org/2001/04/xmlenc#sha256',
        isEmptyUri: true,
    });
    sig.computeSignature(xml, { location: { reference: '/*', action: 'append' } });
    return sig.getSignedXml();
};

const makeZip = async (xml, password = SHARE_CODE, encryptionStrength = 3) => {
    const writer = new zip.ZipWriter(new zip.Uint8ArrayWriter());
    await writer.add('offlineaadhaar.xml', new zip.TextReader(xml), password ? { password, encryptionStrength } : {});
    return Buffer.from(await writer.close());
};

const loadService = (certPaths) => {
    process.env.UIDAI_OFFLINE_EKYC_CERT_PATHS = certPaths;
    const svc = require('../services/aadhaarVerificationService');
    svc.resetCertificateCache();
    return svc;
};

const expectCode = async (promise, code) => {
    try {
        await promise;
    } catch (err) {
        assert.strictEqual(err.code, code, `expected ${code}, got ${err.code}: ${err.message}`);
        return;
    }
    assert.fail(`expected ${code}, but verification succeeded`);
};

const results = [];
const test = async (name, fn) => {
    try {
        await fn();
        results.push(true);
        console.log(`PASS  ${name}`);
    } catch (err) {
        results.push(false);
        console.log(`FAIL  ${name}\n      ${err.message}`);
    }
};

(async () => {
    const uidai = makeKeyPair('trusted-test-signer');
    const attacker = makeKeyPair('attacker');
    const svc = loadService(uidai.certPath);
    const { verifyOfflineEkyc } = svc;

    await test('valid signed file → verified identity, no Aadhaar number returned', async () => {
        const zipBuffer = await makeZip(sign(buildXml(), uidai));
        const r = await verifyOfflineEkyc({ zipBuffer, shareCode: SHARE_CODE, mobile: MOBILE });
        assert.strictEqual(r.name, 'Asha Kumari');
        assert.strictEqual(r.dateOfBirth, '1990-08-15');
        assert.strictEqual(r.gender, 'Female');
        assert.strictEqual(r.referenceLast4, LAST4);
        assert.strictEqual(r.mobileMatched, true);
        assert.ok(r.address.includes('Lucknow') && r.address.endsWith('226010'));
        assert.ok(!r.address.includes('D/O'), 'care-of must be excluded');
        assert.strictEqual(r.photo, null, 'a <Pht> that is not a JPEG must not be returned');
    });

    await test('RSA-SHA1 signed file (older UIDAI samples) is accepted', async () => {
        const zipBuffer = await makeZip(sign(buildXml(), uidai, 'http://www.w3.org/2000/09/xmldsig#rsa-sha1'));
        const r = await verifyOfflineEkyc({ zipBuffer, shareCode: SHARE_CODE });
        assert.strictEqual(r.signatureAlgorithm, 'RSA-SHA1');
        assert.strictEqual(r.mobileMatched, null);
    });

    await test('ZipCrypto (legacy) encrypted ZIP is accepted', async () => {
        const writer = new zip.ZipWriter(new zip.Uint8ArrayWriter());
        await writer.add('a.xml', new zip.TextReader(sign(buildXml(), uidai)), { password: SHARE_CODE, zipCrypto: true });
        const zipBuffer = Buffer.from(await writer.close());
        const r = await verifyOfflineEkyc({ zipBuffer, shareCode: SHARE_CODE });
        assert.strictEqual(r.name, 'Asha Kumari');
    });

    await test('different mobile number → mobileMatched false (not a failure)', async () => {
        const zipBuffer = await makeZip(sign(buildXml(), uidai));
        const r = await verifyOfflineEkyc({ zipBuffer, shareCode: SHARE_CODE, mobile: '9123456789' });
        assert.strictEqual(r.mobileMatched, false);
    });

    await test('wrong Share Code → INVALID_SHARE_CODE', async () => {
        const zipBuffer = await makeZip(sign(buildXml(), uidai));
        await expectCode(verifyOfflineEkyc({ zipBuffer, shareCode: '0000' }), 'INVALID_SHARE_CODE');
    });

    await test('malformed Share Code → INVALID_SHARE_CODE', async () => {
        await expectCode(verifyOfflineEkyc({ zipBuffer: Buffer.from('x'), shareCode: '12' }), 'INVALID_SHARE_CODE');
    });

    await test('edited name after signing → INVALID_SIGNATURE', async () => {
        const tampered = sign(buildXml(), uidai).replace('Asha Kumari', 'Someone Else');
        await expectCode(verifyOfflineEkyc({ zipBuffer: await makeZip(tampered), shareCode: SHARE_CODE }), 'INVALID_SIGNATURE');
    });

    await test('signed by a different key → INVALID_SIGNATURE', async () => {
        const zipBuffer = await makeZip(sign(buildXml(), attacker));
        await expectCode(verifyOfflineEkyc({ zipBuffer, shareCode: SHARE_CODE }), 'INVALID_SIGNATURE');
    });

    await test('attacker embeds own certificate in KeyInfo → still rejected', async () => {
        const zipBuffer = await makeZip(sign(buildXml(), attacker, undefined, true));
        await expectCode(verifyOfflineEkyc({ zipBuffer, shareCode: SHARE_CODE }), 'INVALID_SIGNATURE');
    });

    await test('unsigned XML (parsing alone) is never accepted', async () => {
        await expectCode(verifyOfflineEkyc({ zipBuffer: await makeZip(buildXml()), shareCode: SHARE_CODE }), 'INVALID_SIGNATURE');
    });

    await test('signature wrapping (extra unsigned UidData injected) → rejected or signed data used', async () => {
        const signed = sign(buildXml(), uidai);
        const wrapped = signed.replace('<UidData>', '<UidData><Poi name="Injected Person" dob="01-01-2000" gender="M"/></UidData><UidData>');
        try {
            const r = await verifyOfflineEkyc({ zipBuffer: await makeZip(wrapped), shareCode: SHARE_CODE });
            assert.notStrictEqual(r.name, 'Injected Person', 'unsigned data must never be returned');
        } catch (err) {
            assert.strictEqual(err.code, 'INVALID_SIGNATURE');
        }
    });

    await test('DOCTYPE / entity declarations → INVALID_XML', async () => {
        const evil = '<?xml version="1.0"?><!DOCTYPE x [<!ENTITY a "b">]><OfflinePaperlessKyc referenceId="x"/>';
        await expectCode(verifyOfflineEkyc({ zipBuffer: await makeZip(evil), shareCode: SHARE_CODE }), 'INVALID_XML');
    });

    await test('unencrypted ZIP → INVALID_ZIP', async () => {
        const zipBuffer = await makeZip(sign(buildXml(), uidai), null);
        await expectCode(verifyOfflineEkyc({ zipBuffer, shareCode: SHARE_CODE }), 'INVALID_ZIP');
    });

    await test('not a ZIP → INVALID_ZIP', async () => {
        await expectCode(verifyOfflineEkyc({ zipBuffer: Buffer.from('%PDF-1.7 hello'), shareCode: SHARE_CODE }), 'INVALID_ZIP');
    });

    await test('file generated before the certificate was valid → CERTIFICATE_NOT_VALID', async () => {
        const twoDaysAgo = new Date(Date.now() - 2 * 24 * 3600 * 1000);
        const zipBuffer = await makeZip(sign(buildXml({ generatedAt: twoDaysAgo }), uidai));
        await expectCode(verifyOfflineEkyc({ zipBuffer, shareCode: SHARE_CODE }), 'CERTIFICATE_NOT_VALID');
    });

    await test('file older than the allowed age → XML_TOO_OLD', async () => {
        process.env.AADHAAR_OFFLINE_XML_MAX_AGE_DAYS = '0.00001'; // ≈ 0.9 s
        try {
            const zipBuffer = await makeZip(sign(buildXml({ generatedAt: new Date() }), uidai));
            await new Promise((r) => setTimeout(r, 1500));
            await expectCode(verifyOfflineEkyc({ zipBuffer, shareCode: SHARE_CODE }), 'XML_TOO_OLD');
        } finally {
            delete process.env.AADHAAR_OFFLINE_XML_MAX_AGE_DAYS;
        }
    });

    await test('year-only DOB is supported', async () => {
        const zipBuffer = await makeZip(sign(buildXml({ dob: '1990' }), uidai));
        const r = await verifyOfflineEkyc({ zipBuffer, shareCode: SHARE_CODE });
        assert.strictEqual(r.dateOfBirth, null);
        assert.strictEqual(r.yearOfBirth, 1990);
    });

    await test('no certificate configured → NOT_CONFIGURED (no bypass)', async () => {
        const s = loadService('');
        const zipBuffer = await makeZip(sign(buildXml(), uidai));
        await expectCode(s.verifyOfflineEkyc({ zipBuffer, shareCode: SHARE_CODE }), 'NOT_CONFIGURED');
        loadService(uidai.certPath);
    });

    await test('JPEG photograph is returned as bytes, only from the signed file', async () => {
        const zipBuffer = await makeZip(sign(buildXml({ pht: FAKE_JPEG.toString('base64') }), uidai));
        const r = await verifyOfflineEkyc({ zipBuffer, shareCode: SHARE_CODE });
        assert.ok(Buffer.isBuffer(r.photo) && r.photo.equals(FAKE_JPEG));
    });

    await test('photo swapped after signing → INVALID_SIGNATURE', async () => {
        const signed = sign(buildXml({ pht: FAKE_JPEG.toString('base64') }), uidai);
        const other = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 9), Buffer.from([0xff, 0xd9])]);
        const zipBuffer = await makeZip(signed.replace(FAKE_JPEG.toString('base64'), other.toString('base64')));
        await expectCode(verifyOfflineEkyc({ zipBuffer, shareCode: SHARE_CODE }), 'INVALID_SIGNATURE');
    });

    await test('oversized or non-base64 photo is ignored (identity still verified)', async () => {
        const { extractPhoto } = svc._internal;
        const { DOMParser } = require('@xmldom/xmldom');
        const el = (txt) => new DOMParser().parseFromString(`<UidData><Pht>${txt}</Pht></UidData>`, 'text/xml').documentElement;
        assert.strictEqual(extractPhoto(el('not*base64!')), null);
        assert.strictEqual(extractPhoto(el(Buffer.alloc(300 * 1024, 0xff).toString('base64'))), null);
        assert.ok(extractPhoto(el(FAKE_JPEG.toString('base64'))).equals(FAKE_JPEG));
    });

    await test('mobile hash formula: N = last Aadhaar digit, 0/1 → once', async () => {
        const { hashWithShareCode } = svc._internal;
        assert.strictEqual(hashWithShareCode('9876543210', 'ab12', 0), hashN('9876543210ab12', 1));
        assert.strictEqual(hashWithShareCode('9876543210', 'ab12', 1), hashN('9876543210ab12', 1));
        assert.strictEqual(hashWithShareCode('9876543210', 'ab12', 5), hashN('9876543210ab12', 5));
    });

    fs.rmSync(tmp, { recursive: true, force: true });
    const failed = results.filter((r) => !r).length;
    console.log(failed ? `\n${failed} FAILED` : `\nALL ${results.length} PASSED`);
    process.exit(failed ? 1 : 0);
})().catch((err) => {
    console.error(err);
    fs.rmSync(tmp, { recursive: true, force: true });
    process.exit(1);
});
