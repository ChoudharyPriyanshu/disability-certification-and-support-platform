/**
 * Aadhaar Paperless Offline e-KYC verification.
 *
 * Input:  the password-protected ZIP the resident downloads from UIDAI (myAadhaar) and
 *         the 4-character Share Code they chose when downloading it.
 * Output: the identity details from the XML — ONLY after the XML's digital signature has
 *         been verified against UIDAI's public certificate configured on this server.
 *
 * Trust model
 *  - The signature is checked with the certificate(s) listed in UIDAI_OFFLINE_EKYC_CERT_PATHS
 *    (the official certificate downloaded from uidai.gov.in). A certificate embedded in the
 *    uploaded file is never trusted.
 *  - Parsing the XML alone proves nothing; data is read only from the signed content that
 *    xml-crypto returns after a successful check (defeats signature-wrapping attacks).
 *  - If no certificate is configured, verification fails. There is no fallback or bypass.
 *
 * Privacy
 *  - Everything happens in memory: no temporary files are written, so nothing is left on disk.
 *  - The raw XML, Share Code and mobile/email hashes are never returned, stored or logged.
 *  - Callers receive only name, DOB / year of birth, gender, address (without care-of),
 *    the reference ID (last 4 digits + timestamp), an optional mobile-match flag, and the
 *    photograph as validated JPEG bytes (the caller stores it encrypted, if at all).
 *
 * Not in scope: live UIDAI OTP / online e-KYC. That needs AUA/KUA licensing from UIDAI.
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { DOMParser } = require('@xmldom/xmldom');
const { SignedXml } = require('xml-crypto');
const zip = require('@zip.js/zip.js');

// Run zip.js in-process (no web workers on the server)
zip.configure({ useWebWorkers: false });

const DSIG_NS = 'http://www.w3.org/2000/09/xmldsig#';
const ALLOWED_SIGNATURE_ALGORITHMS = {
    'http://www.w3.org/2000/09/xmldsig#rsa-sha1': 'RSA-SHA1',
    'http://www.w3.org/2001/04/xmldsig-more#rsa-sha256': 'RSA-SHA256',
};

const MAX_ZIP_BYTES = 2 * 1024 * 1024;
const MAX_XML_BYTES = 5 * 1024 * 1024;
// UIDAI photographs are small JPEGs (typically 5–30 KB)
const MAX_PHOTO_BYTES = 200 * 1024;

const getMaxAgeDays = () => {
    const n = parseFloat(process.env.AADHAAR_OFFLINE_XML_MAX_AGE_DAYS || '3');
    return Number.isFinite(n) && n > 0 ? n : 3;
};

class AadhaarVerificationError extends Error {
    constructor(code, message, httpStatus = 422) {
        super(message);
        this.name = 'AadhaarVerificationError';
        this.code = code;
        this.httpStatus = httpStatus;
    }
}

// ───────────────────────── Trusted UIDAI certificates ─────────────────────────
let certCache = null;

/**
 * Load UIDAI's offline e-KYC signing certificate(s). Several can be listed (comma
 * separated) to cover UIDAI certificate rotation. PEM or DER (.cer) are accepted.
 */
const loadTrustedCertificates = () => {
    if (certCache) return certCache;
    const configured = (process.env.UIDAI_OFFLINE_EKYC_CERT_PATHS || '')
        .split(',')
        .map((p) => p.trim())
        .filter(Boolean);

    if (configured.length === 0) {
        throw new AadhaarVerificationError(
            'NOT_CONFIGURED',
            'Aadhaar offline verification is not available right now. Please register by entering your details manually.',
            503
        );
    }

    certCache = configured.map((p) => {
        const resolved = path.isAbsolute(p) ? p : path.join(__dirname, '..', p);
        let cert;
        try {
            cert = new crypto.X509Certificate(fs.readFileSync(resolved));
        } catch (err) {
            certCache = null;
            console.error(`[AadhaarVerification] Cannot load UIDAI certificate ${resolved}: ${err.message}`);
            throw new AadhaarVerificationError(
                'NOT_CONFIGURED',
                'Aadhaar offline verification is not available right now. Please register by entering your details manually.',
                503
            );
        }
        return {
            pem: cert.toString(),
            fingerprint: cert.fingerprint256,
            validFrom: new Date(cert.validFrom),
            validTo: new Date(cert.validTo),
            subject: cert.subject,
        };
    });
    return certCache;
};

/** For tests / after replacing certificate files */
const resetCertificateCache = () => { certCache = null; };

/**
 * Human-readable configuration status (for startup logs and the check script).
 * @returns {{ available: boolean, reason?: string, certificates?: object[] }}
 */
const describeConfiguration = () => {
    const configured = (process.env.UIDAI_OFFLINE_EKYC_CERT_PATHS || '').split(',').map((p) => p.trim()).filter(Boolean);
    if (configured.length === 0) {
        return { available: false, reason: 'UIDAI_OFFLINE_EKYC_CERT_PATHS is not set in backend/.env' };
    }
    const certificates = [];
    for (const p of configured) {
        const resolved = path.isAbsolute(p) ? p : path.join(__dirname, '..', p);
        if (!fs.existsSync(resolved)) {
            return { available: false, reason: `certificate file not found: ${resolved} (see backend/config/uidai/README.md)` };
        }
        try {
            const cert = new crypto.X509Certificate(fs.readFileSync(resolved));
            certificates.push({
                file: resolved,
                subject: cert.subject,
                issuer: cert.issuer,
                validFrom: new Date(cert.validFrom),
                validTo: new Date(cert.validTo),
                expired: new Date(cert.validTo) < new Date(),
                fingerprint256: cert.fingerprint256,
                keyType: cert.publicKey.asymmetricKeyType,
            });
        } catch (err) {
            return { available: false, reason: `cannot read certificate ${resolved}: ${err.message}` };
        }
    }
    if (certificates.every((c) => c.expired)) {
        return { available: false, reason: 'all configured UIDAI certificates have expired — download the current one', certificates };
    }
    return { available: true, certificates };
};

const isConfigured = () => describeConfiguration().available;

// ───────────────────────── ZIP extraction (in memory) ─────────────────────────
/** zip.js writer that aborts once more than `limit` bytes are produced (zip-bomb guard) */
class LimitedTextWriter extends zip.Writer {
    constructor(limit) {
        super();
        this.limit = limit;
        this.size = 0;
        this.chunks = [];
    }

    async writeUint8Array(array) {
        this.size += array.length;
        if (this.size > this.limit) {
            throw new AadhaarVerificationError('INVALID_ZIP', 'The file is larger than a UIDAI offline e-KYC file can be.', 400);
        }
        this.chunks.push(Buffer.from(array));
    }

    getData() {
        return Buffer.concat(this.chunks).toString('utf8');
    }
}

const extractXmlFromZip = async (zipBuffer, shareCode) => {
    if (!Buffer.isBuffer(zipBuffer) || zipBuffer.length === 0 || zipBuffer.length > MAX_ZIP_BYTES) {
        throw new AadhaarVerificationError('INVALID_ZIP', 'Upload the ZIP file downloaded from UIDAI (maximum 2 MB).', 400);
    }
    // ZIP local-file-header signature "PK\x03\x04"
    if (zipBuffer.readUInt32LE(0) !== 0x04034b50) {
        throw new AadhaarVerificationError('INVALID_ZIP', 'This is not a ZIP file. Upload the ZIP downloaded from UIDAI without unzipping it.', 400);
    }

    const reader = new zip.ZipReader(new zip.Uint8ArrayReader(new Uint8Array(zipBuffer)));
    try {
        let entries;
        try {
            entries = await reader.getEntries();
        } catch {
            throw new AadhaarVerificationError('INVALID_ZIP', 'The ZIP file is damaged or could not be read.', 400);
        }

        const files = entries.filter((e) => !e.directory);
        if (files.length !== 1 || !/\.xml$/i.test(files[0].filename)) {
            throw new AadhaarVerificationError('INVALID_ZIP', 'The ZIP must contain exactly one XML file, as downloaded from UIDAI.', 400);
        }
        const entry = files[0];
        // UIDAI always encrypts the file with the Share Code; an unencrypted file is not genuine
        if (!entry.encrypted) {
            throw new AadhaarVerificationError('INVALID_ZIP', 'This ZIP is not protected with a Share Code, so it is not an original UIDAI file.', 400);
        }
        if (entry.uncompressedSize > MAX_XML_BYTES) {
            throw new AadhaarVerificationError('INVALID_ZIP', 'The file is larger than a UIDAI offline e-KYC file can be.', 400);
        }

        try {
            return await entry.getData(new LimitedTextWriter(MAX_XML_BYTES), { password: shareCode, checkSignature: true });
        } catch (err) {
            if (err instanceof AadhaarVerificationError) throw err;
            if (/password/i.test(err.message || '')) {
                throw new AadhaarVerificationError('INVALID_SHARE_CODE', 'The Share Code is incorrect. Enter the 4-character code you set when downloading the file.', 400);
            }
            throw new AadhaarVerificationError('INVALID_ZIP', 'The ZIP file is damaged or could not be opened.', 400);
        }
    } finally {
        await reader.close().catch(() => {});
    }
};

// ───────────────────────── XML helpers ─────────────────────────
const parseXml = (xml) => {
    // Offline e-KYC XML never has a DTD. Refusing DTDs blocks entity-expansion / XXE tricks.
    if (/<!DOCTYPE|<!ENTITY/i.test(xml)) {
        throw new AadhaarVerificationError('INVALID_XML', 'The file is not a valid UIDAI offline e-KYC XML.', 400);
    }
    const errors = [];
    const doc = new DOMParser({
        errorHandler: {
            warning: () => {},
            error: (msg) => errors.push(msg),
            fatalError: (msg) => errors.push(msg),
        },
    }).parseFromString(xml, 'text/xml');
    if (errors.length || !doc || !doc.documentElement) {
        throw new AadhaarVerificationError('INVALID_XML', 'The file is not a valid UIDAI offline e-KYC XML.', 400);
    }
    return doc;
};

const childElements = (node, localName) => {
    const out = [];
    for (let n = node.firstChild; n; n = n.nextSibling) {
        if (n.nodeType === 1 && n.localName === localName) out.push(n);
    }
    return out;
};

const attr = (el, name) => (el && el.getAttribute(name) ? el.getAttribute(name).trim() : '');

/** referenceId = last 4 digits of Aadhaar + YYYYMMDDHHMMSSmmm (IST) */
const parseReferenceId = (referenceId) => {
    const m = /^(\d{4})(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(\d{3})$/.exec(referenceId || '');
    if (!m) return null;
    const [, last4, y, mo, d, h, mi, s, ms] = m;
    const generatedAt = new Date(`${y}-${mo}-${d}T${h}:${mi}:${s}.${ms}+05:30`);
    if (isNaN(generatedAt.getTime())) return null;
    return { last4, generatedAt };
};

const GENDER_MAP = { M: 'Male', F: 'Female', T: 'Other' };

/** DOB is "DD-MM-YYYY" in most files; some carry only "YYYY" */
const parseDob = (value) => {
    const full = /^(\d{2})-(\d{2})-(\d{4})$/.exec(value || '');
    if (full) {
        const [, dd, mm, yyyy] = full;
        const date = new Date(Date.UTC(+yyyy, +mm - 1, +dd));
        if (date.getUTCDate() === +dd && date.getUTCMonth() === +mm - 1) {
            return { dateOfBirth: `${yyyy}-${mm}-${dd}`, yearOfBirth: +yyyy };
        }
    }
    const yearOnly = /^(\d{4})$/.exec(value || '');
    if (yearOnly) return { dateOfBirth: null, yearOfBirth: +yearOnly[1] };
    return { dateOfBirth: null, yearOfBirth: null };
};

// Care-of (S/O, D/O, W/O) is left out on purpose: it is not needed for the certificate.
const ADDRESS_PARTS = ['house', 'street', 'landmark', 'loc', 'vtc', 'po', 'subdist', 'dist', 'state'];
const buildAddress = (poa) => {
    const seen = new Set();
    const parts = ADDRESS_PARTS.map((k) => attr(poa, k)).filter((v) => {
        const key = v.toLowerCase();
        if (!v || seen.has(key)) return false;
        seen.add(key);
        return true;
    });
    const pc = attr(poa, 'pc');
    let address = parts.join(', ');
    if (pc) address += `${address ? ' - ' : ''}${pc}`;
    return address.slice(0, 500);
};

/**
 * The <Pht> element holds the resident's photograph as base64 JPEG. Returns the decoded
 * bytes only if they really are a JPEG of a sensible size; otherwise null (the photo is
 * optional — a file without a usable photo still verifies).
 */
const extractPhoto = (uidData) => {
    const pht = uidData && childElements(uidData, 'Pht')[0];
    const b64 = pht ? (pht.textContent || '').replace(/\s+/g, '') : '';
    if (!b64 || b64.length > Math.ceil(MAX_PHOTO_BYTES / 3) * 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(b64)) return null;
    const bytes = Buffer.from(b64, 'base64');
    // JPEG: starts with FF D8 FF, ends with FF D9
    if (bytes.length < 100 || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) return null;
    return bytes;
};

/**
 * UIDAI mobile/email hash: SHA-256 applied N times to (value + ShareCode), where N is the
 * last digit of the Aadhaar number (0 or 1 → once). Used only as an optional signal.
 */
const hashWithShareCode = (value, shareCode, lastDigit) => {
    const rounds = lastDigit <= 1 ? 1 : lastDigit;
    let h = `${value}${shareCode}`;
    for (let i = 0; i < rounds; i++) h = crypto.createHash('sha256').update(h).digest('hex');
    return h;
};

// ───────────────────────── Signature verification ─────────────────────────
/**
 * Verify the enveloped XML-DSig signature with a trusted UIDAI certificate and return the
 * signed (canonical) XML string — the only content later steps may read.
 */
const verifySignature = (xml, doc) => {
    const root = doc.documentElement;
    if (root.localName !== 'OfflinePaperlessKyc') {
        throw new AadhaarVerificationError('INVALID_XML', 'This is not a UIDAI Paperless Offline e-KYC file.', 400);
    }

    const signatures = doc.getElementsByTagNameNS(DSIG_NS, 'Signature');
    if (signatures.length !== 1 || signatures[0].parentNode !== root) {
        throw new AadhaarVerificationError('INVALID_SIGNATURE', 'The file does not carry a valid UIDAI digital signature.');
    }
    const signatureNode = signatures[0];

    const signedInfo = childElements(signatureNode, 'SignedInfo')[0];
    const method = signedInfo && childElements(signedInfo, 'SignatureMethod')[0];
    const algorithmUri = method ? method.getAttribute('Algorithm') : '';
    if (!ALLOWED_SIGNATURE_ALGORITHMS[algorithmUri]) {
        throw new AadhaarVerificationError('INVALID_SIGNATURE', 'The file is signed with an unsupported algorithm.');
    }
    const references = signedInfo ? childElements(signedInfo, 'Reference') : [];
    // The signature must cover the whole document
    if (references.length !== 1 || references[0].getAttribute('URI') !== '') {
        throw new AadhaarVerificationError('INVALID_SIGNATURE', 'The file does not carry a valid UIDAI digital signature.');
    }

    for (const cert of loadTrustedCertificates()) {
        const sig = new SignedXml({
            publicCert: cert.pem,
            // Never take the key from the document itself
            getCertFromKeyInfo: () => null,
        });
        sig.SignatureAlgorithms = {
            'http://www.w3.org/2000/09/xmldsig#rsa-sha1': sig.SignatureAlgorithms['http://www.w3.org/2000/09/xmldsig#rsa-sha1'],
            'http://www.w3.org/2001/04/xmldsig-more#rsa-sha256': sig.SignatureAlgorithms['http://www.w3.org/2001/04/xmldsig-more#rsa-sha256'],
        };

        let valid = false;
        try {
            sig.loadSignature(signatureNode);
            valid = sig.checkSignature(xml) === true;
        } catch {
            valid = false;
        }
        if (!valid) continue;

        const signedRefs = sig.getSignedReferences();
        if (signedRefs.length !== 1) continue;
        return { signedXml: signedRefs[0], cert, algorithm: ALLOWED_SIGNATURE_ALGORITHMS[algorithmUri] };
    }

    throw new AadhaarVerificationError(
        'INVALID_SIGNATURE',
        'This file could not be verified as digitally signed by UIDAI. It may have been modified. Download a fresh offline e-KYC file from UIDAI and try again.'
    );
};

// ───────────────────────── Public API ─────────────────────────
/**
 * @param {object}  args
 * @param {Buffer}  args.zipBuffer   the uploaded ZIP (kept in memory only)
 * @param {string}  args.shareCode   4-character Share Code
 * @param {string} [args.mobile]     optional 10-digit mobile to compare with the XML's hash
 * @returns {Promise<object>} verified identity (no Aadhaar number; photo as JPEG Buffer or null)
 * @throws  {AadhaarVerificationError}
 */
const verifyOfflineEkyc = async ({ zipBuffer, shareCode, mobile }) => {
    if (typeof shareCode !== 'string' || !/^[A-Za-z0-9]{4}$/.test(shareCode)) {
        throw new AadhaarVerificationError('INVALID_SHARE_CODE', 'Enter the 4-character Share Code you set when downloading the file.', 400);
    }
    // Fail early (before decrypting anything) if the server is not set up
    loadTrustedCertificates();

    const xml = await extractXmlFromZip(zipBuffer, shareCode);
    const doc = parseXml(xml);
    const { signedXml, cert, algorithm } = verifySignature(xml, doc);

    // From here on, read ONLY the signed content
    const signedDoc = parseXml(signedXml);
    const root = signedDoc.documentElement;
    if (root.localName !== 'OfflinePaperlessKyc') {
        throw new AadhaarVerificationError('INVALID_SIGNATURE', 'The signed content is not a UIDAI offline e-KYC document.');
    }

    const referenceId = attr(root, 'referenceId');
    const ref = parseReferenceId(referenceId);
    if (!ref) {
        throw new AadhaarVerificationError('MISSING_DATA', 'The file does not contain a valid UIDAI reference ID.');
    }

    // The signing certificate must have been valid when UIDAI generated the file
    if (ref.generatedAt < cert.validFrom || ref.generatedAt > cert.validTo) {
        throw new AadhaarVerificationError('CERTIFICATE_NOT_VALID', 'The file was not signed within the validity period of UIDAI\'s certificate. Download a fresh file.');
    }

    const now = Date.now();
    const maxAgeDays = getMaxAgeDays();
    if (ref.generatedAt.getTime() > now + 24 * 60 * 60 * 1000) {
        throw new AadhaarVerificationError('INVALID_XML', 'The file has an invalid generation date.');
    }
    if (now - ref.generatedAt.getTime() > maxAgeDays * 24 * 60 * 60 * 1000) {
        throw new AadhaarVerificationError('XML_TOO_OLD', `This file was generated more than ${maxAgeDays} day(s) ago. Download a fresh offline e-KYC file from UIDAI and try again.`);
    }

    const uidData = childElements(root, 'UidData')[0];
    const poi = uidData && childElements(uidData, 'Poi')[0];
    const poa = uidData && childElements(uidData, 'Poa')[0];
    if (!poi) {
        throw new AadhaarVerificationError('MISSING_DATA', 'The file does not contain identity details.');
    }

    const name = attr(poi, 'name').replace(/\s+/g, ' ');
    const { dateOfBirth, yearOfBirth } = parseDob(attr(poi, 'dob'));
    const gender = GENDER_MAP[attr(poi, 'gender').toUpperCase()] || null;
    const address = poa ? buildAddress(poa) : '';
    if (!name) {
        throw new AadhaarVerificationError('MISSING_DATA', 'The file does not contain the resident\'s name.');
    }

    let mobileMatched = null;
    const mobileHash = attr(poi, 'm').toLowerCase();
    if (mobile && /^[6-9]\d{9}$/.test(mobile) && mobileHash) {
        const lastDigit = parseInt(ref.last4.slice(-1), 10);
        mobileMatched = hashWithShareCode(mobile, shareCode, lastDigit) === mobileHash;
    }

    return {
        referenceId,
        referenceLast4: ref.last4,
        xmlGeneratedAt: ref.generatedAt,
        name,
        dateOfBirth,
        yearOfBirth,
        gender,
        address,
        state: poa ? attr(poa, 'state') || null : null,
        pincode: poa ? attr(poa, 'pc') || null : null,
        mobileMatched,
        photo: extractPhoto(uidData),
        signatureAlgorithm: algorithm,
        certificateFingerprint: cert.fingerprint,
    };
};

module.exports = {
    verifyOfflineEkyc,
    isConfigured,
    describeConfiguration,
    resetCertificateCache,
    AadhaarVerificationError,
    // exported for unit tests
    _internal: { parseReferenceId, parseDob, buildAddress, hashWithShareCode, extractPhoto },
};
