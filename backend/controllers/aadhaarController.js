const jwt = require('jsonwebtoken');
const multer = require('multer');
const mongoose = require('mongoose');
const AadhaarVerification = require('../models/AadhaarVerification');
const User = require('../models/User');
const Application = require('../models/Application');
const { encrypt, decrypt, hashIdentifier } = require('../utils/encryption');
const { isValidAadhaarChecksum, sanitize } = require('../middleware/validateRegistration');
const {
    IDENTITY_FIELDS,
    verifiedFieldsFrom,
    isVerified,
    lockedFields,
    fieldToString,
    sameValue,
    normaliseIdentityField,
} = require('../utils/identityFields');
const {
    verifyOfflineEkyc,
    isConfigured,
    AadhaarVerificationError,
} = require('../services/aadhaarVerificationService');

// Version of the consent text shown in the UI. Bump it whenever that text changes.
// v2: the photograph is now kept (encrypted) for the profile card.
const CONSENT_TEXT_VERSION = 'ekyc-offline-consent-v2';
const TOKEN_PURPOSE = 'aadhaar-offline-ekyc-registration';
const REGISTRATION_TOKEN_MINUTES = 30;

/**
 * The ZIP is kept in memory only (never written to disk), so there is no temporary file
 * to clean up and nothing can be left behind if the process crashes mid-request.
 */
const ekycUpload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 2 * 1024 * 1024, files: 1, fields: 6 },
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
const photoDataUrl = (buffer) => (buffer ? `data:image/jpeg;base64,${buffer.toString('base64')}` : null);

/**
 * Summary returned to clients. Never includes the Aadhaar number, hashes or the photo
 * itself (the photo has its own endpoint). `includeAudit` adds the history (admins).
 */
const toStatus = (verification, user, { includeAudit = false } = {}) => {
    const iv = user?.identityVerification || {};
    const status = iv.status || 'UNVERIFIED';
    return {
        status,
        method: verification?.method || iv.method || null,
        verifiedAt: iv.verifiedAt || null,
        aadhaarMasked: maskReference(iv.referenceLast4),
        referenceId: status === 'VERIFIED' ? verification?.referenceId || null : null,
        xmlGeneratedAt: status === 'VERIFIED' ? verification?.xmlGeneratedAt || null : null,
        mobileMatched: verification?.mobileMatched ?? null,
        consentGivenAt: verification?.consent?.givenAt || null,
        lockedFields: lockedFields(user),
        adminCorrected: Boolean(iv.adminCorrected),
        hasPhoto: status === 'VERIFIED' && Boolean(verification?.photo || verification?.$locals?.hasPhoto),
        correctionRequest: iv.correctionRequest?.status ? {
            status: iv.correctionRequest.status,
            message: iv.correctionRequest.message,
            requestedAt: iv.correctionRequest.requestedAt,
            resolvedAt: iv.correctionRequest.resolvedAt,
            resolutionNote: iv.correctionRequest.resolutionNote,
        } : null,
        verifiedDetails: verification && verification.status === 'VERIFIED' && status === 'VERIFIED' ? {
            name: verification.verifiedName,
            gender: verification.verifiedGender,
            yearOfBirth: verification.verifiedYearOfBirth,
            state: verification.verifiedState,
        } : null,
        ...(includeAudit && { history: iv.history || [] }),
    };
};

/** Load the verification record the account currently relies on (photo presence only) */
const loadCurrentVerification = async (user) => {
    const id = user?.identityVerification?.verification;
    if (!id) return null;
    const v = await AadhaarVerification.findById(id).select('+photo');
    if (v) {
        v.$locals.hasPhoto = Boolean(v.photo);
        v.photo = undefined; // never carried further than needed
    }
    return v;
};

/** Remove photos from a user's older verification records (keep only the current one) */
const purgeOldPhotos = (userId, keepId) => AadhaarVerification.updateMany(
    { user: userId, _id: { $ne: keepId }, photo: { $ne: null } },
    { $set: { photo: null } }
);

/**
 * Copy corrected / re-verified identity into the applicant's open applications (drafts and
 * cases in progress), since certificates are generated from the application's snapshot.
 * Decided cases (APPROVED / REJECTED) keep their historical snapshot.
 */
const syncOpenApplications = (user) => Application.updateMany(
    { applicant: user._id, status: { $nin: ['APPROVED', 'REJECTED'] } },
    { $set: { applicantName: user.name, dateOfBirth: user.dateOfBirth, gender: user.gender, address: user.address } }
);

const recordFailure = (userId, code, consent) => AadhaarVerification.create({
    user: userId || null,
    status: 'FAILED',
    failureCode: code,
    consent,
    expiresAt: userId ? null : new Date(Date.now() + 24 * 60 * 60 * 1000),
}).catch((e) => console.error('[Aadhaar] Could not record failed attempt:', e.message));

/**
 * Signed-in applicant (re-)verifying: the 12-digit Aadhaar they type must be the one bound
 * to their account, and its last 4 digits must match the UIDAI reference ID in the file.
 * This is a consistency check, not Aadhaar authentication: the file's signature is what
 * proves UIDAI issued it.
 * @returns {Promise<{ ok: true, newHash?: string } | { ok: false, status: number, code: string, message: string }>}
 */
const checkAccountAadhaar = async (user, aadhaar, referenceLast4) => {
    if (aadhaar.slice(-4) !== referenceLast4) {
        return { ok: false, status: 422, code: 'AADHAAR_MISMATCH', message: 'The last 4 digits of the Aadhaar number you entered do not match the UIDAI file.' };
    }
    const hash = hashIdentifier(aadhaar);
    if (user.aadhaarHash) {
        if (user.aadhaarHash !== hash) {
            return { ok: false, status: 422, code: 'AADHAAR_MISMATCH', message: 'This is not the Aadhaar number linked to your account.' };
        }
        return { ok: true };
    }
    // Older accounts without a stored fingerprint: compare with the encrypted number, if any
    if (user.aadhaar) {
        let stored = null;
        try { stored = decrypt(user.aadhaar); } catch { /* unreadable legacy value */ }
        if (stored && stored !== aadhaar) {
            return { ok: false, status: 422, code: 'AADHAAR_MISMATCH', message: 'This is not the Aadhaar number linked to your account.' };
        }
    }
    if (await User.exists({ aadhaarHash: hash, _id: { $ne: user._id } })) {
        return { ok: false, status: 409, code: 'AADHAAR_IN_USE', message: 'This Aadhaar number is already linked to another account.' };
    }
    return { ok: true, newHash: hash };
};

/**
 * @desc    Verify an Aadhaar Paperless Offline e-KYC ZIP.
 *          - Anonymous (registration): returns a short-lived, single-use token plus the
 *            verified details (and photo) to pre-fill the form; the account is created by
 *            /auth/register.
 *          - Signed-in applicant: (re-)verification. Requires the 12-digit Aadhaar linked to
 *            the account; updates the profile with the verified details and locks them.
 * @route   POST /api/aadhaar/offline-ekyc/verify   (multipart: ekycZip, shareCode, consent, mobile?, aadhaar?)
 * @access  Public (rate-limited) or PwD User
 */
const verifyOfflineKyc = async (req, res, next) => {
    const consentGiven = req.body?.consent === true || req.body?.consent === 'true';
    const shareCode = typeof req.body?.shareCode === 'string' ? req.body.shareCode.trim() : '';
    const mobile = typeof req.body?.mobile === 'string' ? req.body.mobile.trim() : '';
    const aadhaar = typeof req.body?.aadhaar === 'string' ? req.body.aadhaar.replace(/\s+/g, '') : '';
    const dropUpload = () => { if (req.file) req.file.buffer = null; };

    if (req.user && req.user.role !== 'PWD_USER') {
        dropUpload();
        return res.status(403).json({ success: false, code: 'INVALID_INPUT', message: 'Only applicants can verify Aadhaar.' });
    }
    if (!consentGiven) {
        dropUpload();
        return res.status(400).json({
            success: false,
            code: 'CONSENT_REQUIRED',
            message: 'Your consent is required before we can read your Aadhaar offline e-KYC file.',
        });
    }
    if (!req.file) {
        return res.status(400).json({ success: false, code: 'INVALID_ZIP', message: 'Upload the ZIP file downloaded from UIDAI.' });
    }
    // Signed-in users must say which Aadhaar they are verifying, so it can be tied to the account
    if (req.user && !isValidAadhaarChecksum(aadhaar)) {
        dropUpload();
        return res.status(400).json({
            success: false,
            code: 'INVALID_AADHAAR',
            message: 'Enter your 12-digit Aadhaar number (it is checked, not stored).',
        });
    }

    const consent = { given: true, textVersion: CONSENT_TEXT_VERSION, givenAt: new Date() };
    let result;
    try {
        result = await verifyOfflineEkyc({ zipBuffer: req.file.buffer, shareCode, mobile });
    } catch (err) {
        if (!(err instanceof AadhaarVerificationError)) return next(err);
        // Audit the failure without any identity data. Configuration problems are not the user's attempt.
        if (err.code !== 'NOT_CONFIGURED') await recordFailure(req.user?._id, err.code, consent);
        console.warn(`[Aadhaar] Offline e-KYC verification failed: ${err.code}`);
        return res.status(err.httpStatus).json({ success: false, code: err.code, message: err.message });
    } finally {
        // Drop our reference to the uploaded bytes as soon as possible
        dropUpload();
    }

    const photo = result.photo;
    result.photo = null;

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
        photo: photo ? encrypt(photo.toString('base64')) : null,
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
        referenceId: result.referenceId,
        mobileMatched: result.mobileMatched,
        // The resident's own photo, returned once over HTTPS so they can review it
        photo: photoDataUrl(photo),
    };

    // ── Signed-in applicant: (re-)verification ──
    if (req.user) {
        const user = await User.findById(req.user._id).select('+aadhaar +aadhaarHash');
        const check = await checkAccountAadhaar(user, aadhaar, result.referenceLast4);
        if (!check.ok) {
            await recordFailure(user._id, check.code, consent);
            return res.status(check.status).json({ success: false, code: check.code, message: check.message });
        }

        const wasVerified = isVerified(user);
        const verification = await AadhaarVerification.create({ ...record, user: user._id, consumedAt: new Date() });

        // Profile now reflects the verified identity
        const fresh = {
            name: result.name,
            dateOfBirth: result.dateOfBirth ? new Date(result.dateOfBirth) : undefined,
            gender: result.gender || undefined,
            address: result.address && result.address.length >= 10 ? result.address : undefined,
        };
        const changes = [];
        for (const field of IDENTITY_FIELDS) {
            if (fresh[field] === undefined || sameValue(field, user[field], fresh[field])) continue;
            changes.push({ field, from: fieldToString(field, user[field]), to: fieldToString(field, fresh[field]) });
            user[field] = fresh[field];
        }
        if (check.newHash) user.aadhaarHash = check.newHash;

        const iv = user.identityVerification;
        iv.status = 'VERIFIED';
        iv.method = 'OFFLINE_EKYC_XML';
        iv.verifiedAt = new Date();
        iv.verification = verification._id;
        iv.referenceLast4 = result.referenceLast4;
        iv.verifiedFields = verifiedFieldsFrom(result);
        iv.adminCorrected = false; // the profile again matches UIDAI's data
        if (iv.correctionRequest?.status === 'PENDING') {
            iv.correctionRequest.status = 'RESOLVED';
            iv.correctionRequest.resolvedAt = new Date();
            iv.correctionRequest.resolutionNote = 'Resolved by re-verifying with a fresh UIDAI file.';
        }
        iv.history.push({
            action: wasVerified ? 'REVERIFIED' : 'VERIFIED',
            by: user._id,
            byRole: 'PWD_USER',
            changes,
            referenceLast4: result.referenceLast4,
        });
        await user.save();
        await purgeOldPhotos(user._id, verification._id);
        if (changes.length) await syncOpenApplications(user);

        verification.$locals.hasPhoto = Boolean(photo);
        return res.json({
            success: true,
            message: wasVerified
                ? 'Aadhaar re-verified. Your profile has been updated with your latest UIDAI details.'
                : 'Aadhaar verified. Your profile has been updated with your verified details.',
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
        data: { verificationToken, expiresAt, prefill },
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
        const verification = await loadCurrentVerification(user);
        res.json({ success: true, data: toStatus(verification, user) });
    } catch (error) {
        next(error);
    }
};

/** Send the photo of a user's current verification, or 404 */
const sendPhoto = async (res, user) => {
    if (!isVerified(user) || !user.identityVerification.verification) {
        return res.status(404).json({ success: false, message: 'No verified photograph on record' });
    }
    const v = await AadhaarVerification.findById(user.identityVerification.verification).select('+photo');
    if (!v?.photo) {
        return res.status(404).json({ success: false, message: 'No verified photograph on record' });
    }
    let bytes;
    try {
        bytes = Buffer.from(decrypt(v.photo), 'base64');
    } catch {
        return res.status(404).json({ success: false, message: 'The photograph could not be read' });
    }
    res.set({
        'Content-Type': 'image/jpeg',
        'Content-Length': bytes.length,
        'Cache-Control': 'no-store, private',
        'X-Content-Type-Options': 'nosniff',
        'Content-Disposition': 'inline; filename="photo.jpg"',
    });
    return res.send(bytes);
};

/**
 * @desc    The signed-in applicant's verified Aadhaar photograph
 * @route   GET /api/aadhaar/photo
 * @access  Private (PwD User)
 */
const getMyPhoto = async (req, res, next) => {
    try {
        const user = await User.findById(req.user._id).select('identityVerification');
        return await sendPhoto(res, user);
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
 * @desc    Applicant asks an admin to correct a locked (verified) detail
 * @route   POST /api/aadhaar/correction-request   { message }
 * @access  Private (PwD User)
 */
const requestCorrection = async (req, res, next) => {
    try {
        const message = sanitize(String(req.body?.message || '').trim());
        if (message.length < 10 || message.length > 500) {
            return res.status(400).json({ success: false, message: 'Describe what is wrong and what it should be (10–500 characters).' });
        }
        const user = await User.findById(req.user._id);
        if (!isVerified(user)) {
            return res.status(400).json({ success: false, message: 'Your details are not locked — you can edit them on your profile.' });
        }
        if (user.identityVerification.correctionRequest?.status === 'PENDING') {
            return res.status(409).json({ success: false, message: 'You already have a correction request waiting for review.' });
        }
        user.identityVerification.correctionRequest = { status: 'PENDING', message, requestedAt: new Date() };
        user.identityVerification.history.push({ action: 'CORRECTION_REQUESTED', by: user._id, byRole: 'PWD_USER', reason: message });
        await user.save();
        res.status(201).json({
            success: true,
            message: 'Correction request sent. An administrator will review it.',
            data: toStatus(await loadCurrentVerification(user), user),
        });
    } catch (error) {
        next(error);
    }
};

// ───────────────────────── Admin ─────────────────────────
const loadApplicant = async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.userId)) {
        res.status(404).json({ success: false, message: 'Applicant not found' });
        return null;
    }
    const user = await User.findById(req.params.userId);
    if (!user) res.status(404).json({ success: false, message: 'Applicant not found' });
    return user;
};

const readReason = (req, res, label = 'reason') => {
    const reason = sanitize(String(req.body?.reason || '').trim());
    if (reason.length < 10 || reason.length > 500) {
        res.status(400).json({ success: false, message: `A ${label} of 10–500 characters is required. It is kept in the audit trail.` });
        return null;
    }
    return reason;
};

/**
 * @desc    Applicant's identity verification, with its audit trail
 * @route   GET /api/aadhaar/users/:userId
 * @access  Private (Admin)
 */
const getUserIdentity = async (req, res, next) => {
    try {
        const user = await loadApplicant(req, res);
        if (!user) return;
        const verification = await loadCurrentVerification(user);
        res.json({
            success: true,
            data: {
                ...toStatus(verification, user, { includeAudit: true }),
                profile: { name: user.name, dateOfBirth: user.dateOfBirth, gender: user.gender, address: user.address },
            },
        });
    } catch (error) {
        next(error);
    }
};

/**
 * @desc    Applicant's verified photograph (for identity checks)
 * @route   GET /api/aadhaar/users/:userId/photo
 * @access  Private (Admin)
 */
const getUserPhoto = async (req, res, next) => {
    try {
        const user = await loadApplicant(req, res);
        if (!user) return;
        return await sendPhoto(res, user);
    } catch (error) {
        next(error);
    }
};

/**
 * @desc    Correct verified identity details (audited; reason required)
 * @route   PUT /api/aadhaar/users/:userId/identity   { changes: { name?, dateOfBirth?, gender?, address? }, reason }
 * @access  Private (Admin)
 */
const adminCorrectIdentity = async (req, res, next) => {
    try {
        const reason = readReason(req, res);
        if (!reason) return;
        const user = await loadApplicant(req, res);
        if (!user) return;
        if (!isVerified(user)) {
            return res.status(400).json({ success: false, message: 'This applicant is not verified, so their details are not locked. They can edit them on their profile.' });
        }

        const requested = req.body?.changes && typeof req.body.changes === 'object' ? req.body.changes : {};
        const unknown = Object.keys(requested).filter((k) => !IDENTITY_FIELDS.includes(k));
        if (unknown.length) {
            return res.status(400).json({ success: false, message: `Only ${IDENTITY_FIELDS.join(', ')} can be corrected here.` });
        }

        const changes = [];
        for (const field of IDENTITY_FIELDS) {
            if (requested[field] === undefined || requested[field] === '') continue;
            const { value, error } = normaliseIdentityField(field, requested[field]);
            if (error) return res.status(400).json({ success: false, message: error, errors: [{ field, message: error }] });
            if (sameValue(field, user[field], value)) continue;
            changes.push({ field, from: fieldToString(field, user[field]), to: fieldToString(field, value) });
            user[field] = value;
        }
        if (changes.length === 0) {
            return res.status(400).json({ success: false, message: 'No details were changed.' });
        }

        const iv = user.identityVerification;
        iv.adminCorrected = true;
        if (iv.correctionRequest?.status === 'PENDING') {
            iv.correctionRequest.status = 'RESOLVED';
            iv.correctionRequest.resolvedAt = new Date();
            iv.correctionRequest.resolvedBy = req.user._id;
            iv.correctionRequest.resolutionNote = reason;
        }
        iv.history.push({ action: 'ADMIN_CORRECTION', by: req.user._id, byRole: 'ADMIN', reason, changes });
        await user.save();
        await syncOpenApplications(user);
        console.log(`[Aadhaar] Admin ${req.user.email} corrected ${changes.map((c) => c.field).join(', ')} for user ${user._id}`);

        res.json({
            success: true,
            message: 'Details corrected. The change is recorded in the applicant\'s audit trail.',
            data: toStatus(await loadCurrentVerification(user), user, { includeAudit: true }),
        });
    } catch (error) {
        next(error);
    }
};

/**
 * @desc    Reject a pending correction request
 * @route   POST /api/aadhaar/users/:userId/correction-request/reject   { reason }
 * @access  Private (Admin)
 */
const adminRejectCorrection = async (req, res, next) => {
    try {
        const reason = readReason(req, res);
        if (!reason) return;
        const user = await loadApplicant(req, res);
        if (!user) return;
        const iv = user.identityVerification;
        if (iv.correctionRequest?.status !== 'PENDING') {
            return res.status(400).json({ success: false, message: 'There is no pending correction request.' });
        }
        iv.correctionRequest.status = 'REJECTED';
        iv.correctionRequest.resolvedAt = new Date();
        iv.correctionRequest.resolvedBy = req.user._id;
        iv.correctionRequest.resolutionNote = reason;
        iv.history.push({ action: 'CORRECTION_REJECTED', by: req.user._id, byRole: 'ADMIN', reason });
        await user.save();
        res.json({
            success: true,
            message: 'Correction request rejected.',
            data: toStatus(await loadCurrentVerification(user), user, { includeAudit: true }),
        });
    } catch (error) {
        next(error);
    }
};

/**
 * @desc    Revoke an applicant's verification (e.g. suspected misuse). Unlocks the fields,
 *          deletes the stored photograph; the applicant may verify again.
 * @route   POST /api/aadhaar/users/:userId/revoke   { reason }
 * @access  Private (Admin)
 */
const adminRevokeVerification = async (req, res, next) => {
    try {
        const reason = readReason(req, res);
        if (!reason) return;
        const user = await loadApplicant(req, res);
        if (!user) return;
        if (!isVerified(user)) {
            return res.status(400).json({ success: false, message: 'This applicant is not verified.' });
        }
        const iv = user.identityVerification;
        iv.status = 'UNVERIFIED';
        iv.verifiedFields = [];
        iv.adminCorrected = false;
        if (iv.correctionRequest?.status === 'PENDING') {
            iv.correctionRequest.status = 'RESOLVED';
            iv.correctionRequest.resolvedAt = new Date();
            iv.correctionRequest.resolvedBy = req.user._id;
            iv.correctionRequest.resolutionNote = 'Verification revoked by an administrator.';
        }
        iv.history.push({ action: 'REVOKED', by: req.user._id, byRole: 'ADMIN', reason, referenceLast4: iv.referenceLast4 });
        await user.save();
        await AadhaarVerification.updateMany({ user: user._id, photo: { $ne: null } }, { $set: { photo: null } });
        console.log(`[Aadhaar] Admin ${req.user.email} revoked identity verification of user ${user._id}`);

        res.json({
            success: true,
            message: 'Verification revoked. The applicant\'s details are unlocked and the photograph was deleted.',
            data: toStatus(null, user, { includeAudit: true }),
        });
    } catch (error) {
        next(error);
    }
};

// ───────────────────────── Used by registerUser ─────────────────────────
/**
 * Validate a registration token and atomically claim its verification record.
 * Returns { verification, identity } or throws AadhaarVerificationError.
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
    getMyPhoto,
    getAvailability,
    requestCorrection,
    getUserIdentity,
    getUserPhoto,
    adminCorrectIdentity,
    adminRejectCorrection,
    adminRevokeVerification,
    claimRegistrationVerification,
    releaseRegistrationVerification,
    linkVerificationToUser,
    CONSENT_TEXT_VERSION,
};
