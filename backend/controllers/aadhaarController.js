const jwt = require('jsonwebtoken');
const multer = require('multer');
const AadhaarVerification = require('../models/AadhaarVerification');
const User = require('../models/User');
const { decrypt } = require('../utils/encryption');
const {
    verifyOfflineEkyc,
    isConfigured,
    AadhaarVerificationError,
} = require('../services/aadhaarVerificationService');

// Version of the consent text shown in the UI. Bump it whenever that text changes.
const CONSENT_TEXT_VERSION = 'ekyc-offline-consent-v1';
const TOKEN_PURPOSE = 'aadhaar-offline-ekyc-registration';
const REGISTRATION_TOKEN_MINUTES = 30;

/**
 * The ZIP is kept in memory only (never written to disk), so there is no temporary file
 * to clean up and nothing can be left behind if the process crashes mid-request.
 */
const ekycUpload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 2 * 1024 * 1024, files: 1, fields: 5 },
    fileFilter: (req, file, cb) => {
        if (/\.zip$/i.test(file.originalname)) return cb(null, true);
        cb(new AadhaarVerificationError('INVALID_ZIP', 'Upload the .zip file downloaded from UIDAI.', 400));
    },
}).single('ekycZip');

/** Run multer and turn its errors into the same JSON shape as verification errors */
const handleUpload = (req, res, next) => {
    ekycUpload(req, res, (err) => {
        if (!err) return next();
        const tooLarge = err.code === 'LIMIT_FILE_SIZE';
        return res.status(400).json({
            success: false,
            code: err.code === 'INVALID_ZIP' || tooLarge ? 'INVALID_ZIP' : 'INVALID_INPUT',
            message: tooLarge ? 'The file is too large. A UIDAI offline e-KYC ZIP is under 2 MB.' : (err.message || 'Upload failed'),
        });
    });
};

const maskReference = (last4) => (last4 ? `XXXX-XXXX-${last4}` : null);

/** Summary returned to clients — never includes the full referenceId timestamp or hashes */
const toStatus = (verification, user) => ({
    status: user?.identityVerification?.status || 'UNVERIFIED',
    method: verification?.method || user?.identityVerification?.method || null,
    verifiedAt: user?.identityVerification?.verifiedAt || null,
    aadhaarMasked: maskReference(user?.identityVerification?.referenceLast4),
    mobileMatched: verification?.mobileMatched ?? null,
    consentGivenAt: verification?.consent?.givenAt || null,
    verifiedDetails: verification && verification.status === 'VERIFIED' ? {
        name: verification.verifiedName,
        gender: verification.verifiedGender,
        yearOfBirth: verification.verifiedYearOfBirth,
        state: verification.verifiedState,
    } : null,
});

/**
 * @desc    Verify an Aadhaar Paperless Offline e-KYC ZIP.
 *          - Anonymous (registration): returns a short-lived, single-use token plus the
 *            verified details to pre-fill the form; the account is created by /auth/register.
 *          - Signed-in applicant: links the verification to the account and updates the
 *            profile with the verified details.
 * @route   POST /api/aadhaar/offline-ekyc/verify   (multipart: ekycZip, shareCode, consent, mobile?)
 * @access  Public (rate-limited) or PwD User
 */
const verifyOfflineKyc = async (req, res, next) => {
    const consentGiven = req.body?.consent === true || req.body?.consent === 'true';
    const shareCode = typeof req.body?.shareCode === 'string' ? req.body.shareCode.trim() : '';
    const mobile = typeof req.body?.mobile === 'string' ? req.body.mobile.trim() : '';

    if (req.user && req.user.role !== 'PWD_USER') {
        return res.status(403).json({ success: false, code: 'INVALID_INPUT', message: 'Only applicants can verify Aadhaar.' });
    }
    if (!consentGiven) {
        return res.status(400).json({
            success: false,
            code: 'CONSENT_REQUIRED',
            message: 'Your consent is required before we can read your Aadhaar offline e-KYC file.',
        });
    }
    if (!req.file) {
        return res.status(400).json({ success: false, code: 'INVALID_ZIP', message: 'Upload the ZIP file downloaded from UIDAI.' });
    }

    const consent = { given: true, textVersion: CONSENT_TEXT_VERSION, givenAt: new Date() };
    let result;
    try {
        result = await verifyOfflineEkyc({ zipBuffer: req.file.buffer, shareCode, mobile });
    } catch (err) {
        if (!(err instanceof AadhaarVerificationError)) return next(err);

        // Audit the failure without any identity data. Configuration problems are not the user's attempt.
        if (err.code !== 'NOT_CONFIGURED') {
            await AadhaarVerification.create({
                user: req.user?._id || null,
                status: 'FAILED',
                failureCode: err.code,
                consent,
                expiresAt: req.user ? null : new Date(Date.now() + 24 * 60 * 60 * 1000),
            }).catch((e) => console.error('[Aadhaar] Could not record failed attempt:', e.message));
        }
        console.warn(`[Aadhaar] Offline e-KYC verification failed: ${err.code}`);
        return res.status(err.httpStatus).json({ success: false, code: err.code, message: err.message });
    } finally {
        // Drop our reference to the uploaded bytes as soon as possible
        if (req.file) req.file.buffer = null;
    }

    const record = {
        status: 'VERIFIED',
        referenceId: result.referenceId,
        xmlGeneratedAt: result.xmlGeneratedAt,
        verifiedName: result.name,
        verifiedDob: result.dateOfBirth ? new Date(`${result.dateOfBirth}T00:00:00Z`) : null,
        verifiedYearOfBirth: result.yearOfBirth,
        verifiedGender: result.gender,
        verifiedState: result.state,
        verifiedPincode: result.pincode,
        mobileMatched: result.mobileMatched,
        signatureAlgorithm: result.signatureAlgorithm,
        certificateFingerprint: result.certificateFingerprint,
        consent,
    };

    const prefill = {
        name: result.name,
        dateOfBirth: result.dateOfBirth,
        yearOfBirth: result.yearOfBirth,
        gender: result.gender,
        address: result.address,
        aadhaarLast4: result.referenceLast4,
        mobileMatched: result.mobileMatched,
    };

    // ── Signed-in applicant: link to the account ──
    if (req.user) {
        const user = await User.findById(req.user._id).select('+aadhaar');
        // The Aadhaar given at registration must be the one in the verified file
        if (user.aadhaar) {
            let storedLast4 = null;
            try { storedLast4 = decrypt(user.aadhaar).slice(-4); } catch { /* unreadable legacy value */ }
            if (storedLast4 && storedLast4 !== result.referenceLast4) {
                await AadhaarVerification.create({ user: user._id, status: 'FAILED', failureCode: 'AADHAAR_MISMATCH', consent });
                return res.status(422).json({
                    success: false,
                    code: 'AADHAAR_MISMATCH',
                    message: 'This e-KYC file belongs to a different Aadhaar number than the one on your account.',
                });
            }
        }

        const verification = await AadhaarVerification.create({ ...record, user: user._id, consumedAt: new Date() });
        user.identityVerification = {
            status: 'VERIFIED',
            method: 'OFFLINE_EKYC_XML',
            verifiedAt: new Date(),
            verification: verification._id,
            referenceLast4: result.referenceLast4,
        };
        // Profile now reflects the verified identity
        user.name = result.name;
        if (result.dateOfBirth) user.dateOfBirth = new Date(result.dateOfBirth);
        if (result.gender) user.gender = result.gender;
        if (result.address && result.address.length >= 10) user.address = result.address;
        await user.save();

        return res.json({
            success: true,
            message: 'Aadhaar verified. Your profile has been updated with your verified details.',
            data: { ...toStatus(verification, user), prefill },
        });
    }

    // ── Registration: single-use token, expires in 30 minutes ──
    const expiresAt = new Date(Date.now() + REGISTRATION_TOKEN_MINUTES * 60 * 1000);
    const verification = await AadhaarVerification.create({ ...record, expiresAt });
    const verificationToken = jwt.sign(
        {
            purpose: TOKEN_PURPOSE,
            vid: verification._id.toString(),
            // The verified identity travels in the signed token so the registration step can
            // enforce it without storing the address in the verification record.
            identity: {
                name: result.name,
                dateOfBirth: result.dateOfBirth,
                yearOfBirth: result.yearOfBirth,
                gender: result.gender,
                address: result.address,
                last4: result.referenceLast4,
            },
        },
        process.env.JWT_SECRET,
        { expiresIn: `${REGISTRATION_TOKEN_MINUTES}m` }
    );

    return res.json({
        success: true,
        message: 'Aadhaar verified. Your details have been filled in from your verified e-KYC.',
        data: {
            verificationToken,
            expiresAt,
            prefill,
        },
    });
};

/**
 * @desc    Current user's identity verification status
 * @route   GET /api/aadhaar/status
 * @access  Private (PwD User)
 */
const getVerificationStatus = async (req, res, next) => {
    try {
        const user = await User.findById(req.user._id).select('identityVerification');
        const verification = user?.identityVerification?.verification
            ? await AadhaarVerification.findById(user.identityVerification.verification)
            : null;
        res.json({ success: true, data: toStatus(verification, user) });
    } catch (error) {
        next(error);
    }
};

/**
 * @desc    Is offline e-KYC available on this server? (lets the UI hide the option)
 * @route   GET /api/aadhaar/offline-ekyc/availability
 * @access  Public
 */
const getAvailability = (req, res) => {
    res.json({ success: true, data: { available: isConfigured(), consentTextVersion: CONSENT_TEXT_VERSION } });
};

/**
 * Used by registerUser: validate a registration token and atomically claim its
 * verification record. Returns { verification, identity } or throws AadhaarVerificationError.
 */
const claimRegistrationVerification = async (token) => {
    let payload;
    try {
        payload = jwt.verify(token, process.env.JWT_SECRET);
    } catch {
        throw new AadhaarVerificationError('TOKEN_INVALID', 'Your Aadhaar verification has expired. Please verify again.', 400);
    }
    if (payload.purpose !== TOKEN_PURPOSE || !payload.vid || !payload.identity) {
        throw new AadhaarVerificationError('TOKEN_INVALID', 'Your Aadhaar verification is not valid. Please verify again.', 400);
    }
    const verification = await AadhaarVerification.findOneAndUpdate(
        { _id: payload.vid, status: 'VERIFIED', user: null, consumedAt: null },
        { $set: { consumedAt: new Date() } },
        { returnDocument: 'after' }
    );
    if (!verification) {
        throw new AadhaarVerificationError('TOKEN_INVALID', 'This Aadhaar verification has already been used or has expired. Please verify again.', 400);
    }
    return { verification, identity: payload.identity };
};

/** Undo a claim if account creation fails after it */
const releaseRegistrationVerification = (verificationId) => AadhaarVerification.updateOne(
    { _id: verificationId, user: null },
    { $set: { consumedAt: null } }
).catch(() => {});

/** Attach a claimed verification to the newly created account */
const linkVerificationToUser = (verificationId, userId) => AadhaarVerification.updateOne(
    { _id: verificationId },
    { $set: { user: userId, expiresAt: null } }
);

module.exports = {
    handleUpload,
    verifyOfflineKyc,
    getVerificationStatus,
    getAvailability,
    claimRegistrationVerification,
    releaseRegistrationVerification,
    linkVerificationToUser,
    CONSENT_TEXT_VERSION,
};
