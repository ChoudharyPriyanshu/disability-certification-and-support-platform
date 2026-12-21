const crypto = require('crypto');
const fs = require('fs');
const Certificate = require('../models/Certificate');
const Application = require('../models/Application');
const Admin = require('../models/Admin');
const Doctor = require('../models/Doctor');
const generateCertificatePDF = require('../utils/generateCertificate');
const blockchainService = require('../services/blockchainService');
const { notifyCertificateEvent, notifySafely } = require('../services/notificationService');
const { resolveUploadPath } = require('../utils/uploadPaths');

// A generation lock older than this is considered abandoned (e.g. server crashed mid-way)
const LOCK_STALE_MS = 15 * 60 * 1000;

// Certificate states that exist on-chain and may be shown/downloaded/verified
const ISSUED_STATES = ['CONFIRMED', 'REVOKED'];

const maskName = (name) => {
    if (!name || typeof name !== 'string') return 'N/A';
    return name
        .trim()
        .split(/\s+/)
        .map((part) => {
            if (part.length <= 2) return part[0] + '*';
            return part[0] + '*'.repeat(part.length - 2) + part[part.length - 1];
        })
        .join(' ');
};

const sha256File = (filePath) => crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');

// ───────────────────────── DB-level generation lock ─────────────────────────
const acquireGenerationLock = (applicationId) => Application.findOneAndUpdate(
    {
        _id: applicationId,
        $or: [
            { certificateGenerationLockedAt: null },
            { certificateGenerationLockedAt: { $lt: new Date(Date.now() - LOCK_STALE_MS) } },
        ],
    },
    { $set: { certificateGenerationLockedAt: new Date() } },
    { new: true }
);

const releaseGenerationLock = (applicationId) => Application.updateOne(
    { _id: applicationId },
    { $set: { certificateGenerationLockedAt: null } }
).catch((err) => console.error(`[CertificateController] Failed to release generation lock for ${applicationId}:`, err.message));

// ───────────────────────── PDF building ─────────────────────────
/**
 * B-11: certificates for temporary / progressive conditions expire on the
 * re-assessment date the doctor set; permanent conditions are lifetime (null).
 */
const getValidUntil = (application) => {
    const evaluation = application.doctorEvaluation || {};
    if (evaluation.conditionNature === 'TEMPORARY' && evaluation.reassessmentDate) {
        return new Date(evaluation.reassessmentDate);
    }
    return null;
};

const buildCertificatePdf = async ({ application, certificateNumber, issuedByName, issuedDate }) => {
    const certificateData = {
        certificateNumber,
        applicantId: application.applicant._id || application.applicant,
        applicantName: application.applicantName || application.applicant.name,
        dateOfBirth: application.dateOfBirth || application.applicant.dateOfBirth,
        gender: application.gender || application.applicant.gender,
        address: application.address || application.applicant.address,
        disabilityType: application.doctorEvaluation?.disabilityType || application.disabilityType,
        disabilityPercentage: application.doctorEvaluation?.disabilityPercentage ?? 0,
        doctorName: application.assignedDoctor?.name,
        issuedByName,
        issuedDate,
        validUntil: getValidUntil(application),
    };

    const pdfResult = await generateCertificatePDF(certificateData);
    const pdfHash = sha256File(pdfResult.filePath);
    console.log(`[CertificateController] Calculated PDF SHA-256 Hash for ${certificateNumber}: ${pdfHash}`);
    return { pdfResult, pdfHash, certificateData };
};

const buildChainParams = (cert) => ({
    certificateId: cert.certificateNumber,
    certificateHash: cert.certificateHash,
    authorityId: cert.onChainMeta?.authorityId || cert.issuedBy.toString(),
    doctorId: cert.onChainMeta?.doctorId || 'DOC-UNKNOWN',
    hospitalId: cert.onChainMeta?.hospitalId || 'HOSP-SAKSHAM',
    disabilityCategory: cert.disabilityType,
    disabilityPercentage: cert.disabilityPercentage,
    version: cert.certificateVersion || 1,
});

// ───────────────────────── Issuance state transitions ─────────────────────────
const markConfirmed = async (cert, { transactionHash, contractAddress, blockNumber, network, certificateVersion }) => {
    cert.blockchainStatus = 'CONFIRMED';
    if (transactionHash) {
        cert.transactionHash = transactionHash;
        cert.blockchainTxHash = transactionHash;
    }
    cert.contractAddress = contractAddress || cert.contractAddress;
    cert.blockchainNetwork = network || blockchainService.getNetworkLabel();
    if (blockNumber) cert.blockchainBlockNumber = blockNumber;
    cert.certificateVersion = certificateVersion || cert.certificateVersion || 1;
    cert.isVerified = true;
    cert.blockchainError = null;
    await cert.save();

    // Re-issue: link the revoked predecessor to this certificate
    if (cert.replaces) {
        await Certificate.updateOne({ _id: cert.replaces }, { $set: { supersededBy: cert._id } })
            .catch((err) => console.error(`[CertificateController] Could not link ${cert.replaces} → ${cert._id}:`, err.message));
    }

    notifySafely(() => notifyCertificateEvent(cert, 'ISSUED'), `Certificate issued email (${cert.certificateNumber})`);
    return cert;
};

const markFailed = async (cert, message) => {
    cert.blockchainStatus = 'FAILED';
    cert.blockchainError = message;
    try {
        await cert.save();
    } catch (err) {
        console.error(`[CertificateController] Could not record failure for ${cert.certificateNumber}:`, err.message);
    }
};

/**
 * Send the issuance transaction for a PENDING/FAILED certificate record and wait for it.
 * The record already exists in MongoDB, so a failure at ANY point here leaves a
 * resumable state rather than an orphaned on-chain certificate.
 */
const submitAndConfirm = async (cert, res) => {
    cert.blockchainStatus = 'PENDING';
    cert.blockchainError = null;
    cert.lastAttemptAt = new Date();
    await cert.save();

    let txResult;
    try {
        txResult = await blockchainService.issueCertificateOnChain(buildChainParams(cert), {
            onSubmitted: async (txHash) => {
                // Persist the tx hash BEFORE waiting, so a later failure can be reconciled
                try {
                    cert.transactionHash = txHash;
                    cert.blockchainTxHash = txHash;
                    await cert.save();
                } catch (err) {
                    console.error(`[CertificateController] Could not persist tx hash ${txHash}:`, err.message);
                }
            },
        });
    } catch (chainError) {
        if (chainError.code === 'TX_PENDING') {
            return res.status(202).json({
                success: true,
                message: `Transaction submitted but not yet confirmed. Click "Generate Certificate" again in a minute to finalise. (${chainError.message})`,
                data: cert,
            });
        }
        console.error(`[CertificateController] Blockchain transaction failed for ${cert.certificateNumber}:`, chainError.message);
        await markFailed(cert, chainError.message);
        const isBalanceError = /insufficient|gas tokens/i.test(chainError.message);
        return res.status(isBalanceError ? 400 : 502).json({
            success: false,
            message: `Blockchain issuance failed: ${chainError.message}. The certificate was saved as FAILED and can be retried safely.`,
        });
    }

    if (txResult.recovered && String(txResult.certificateHash).toLowerCase() !== cert.certificateHash.toLowerCase()) {
        const msg = 'A certificate with this ID already exists on-chain with a different hash. Manual review required.';
        await markFailed(cert, msg);
        return res.status(409).json({ success: false, message: msg });
    }

    await markConfirmed(cert, txResult);
    console.log(`[CertificateController] 🎉 Certificate ${cert.certificateNumber} confirmed on-chain. Tx: ${cert.transactionHash}`);
    return res.status(201).json({
        success: true,
        message: 'Certificate generated and confirmed on Polygon Amoy blockchain successfully',
        data: cert,
    });
};

/**
 * Continue issuance of a certificate record left in PENDING/FAILED by an earlier attempt.
 */
const resumeIssuance = async (cert, application, res) => {
    console.log(`[CertificateController] Resuming certificate ${cert.certificateNumber} (status ${cert.blockchainStatus})`);

    const state = await blockchainService.getOnChainState(cert.certificateNumber, cert.contractAddress);
    if (!state.available) {
        return res.status(503).json({
            success: false,
            message: 'Blockchain is currently unreachable, so the certificate state cannot be confirmed. Please retry shortly.',
        });
    }

    // Case 1: the earlier transaction did land — only the DB update was missing
    if (state.exists) {
        if (String(state.data.certificateHash).toLowerCase() !== String(cert.certificateHash).toLowerCase()) {
            const msg = 'On-chain hash differs from the stored certificate hash. Manual review required.';
            await markFailed(cert, msg);
            return res.status(409).json({ success: false, message: msg });
        }
        let blockNumber = null;
        if (cert.transactionHash) {
            try {
                const receipt = await blockchainService.getProvider().getTransactionReceipt(cert.transactionHash);
                blockNumber = receipt?.blockNumber || null;
            } catch { /* block number is informational */ }
        }
        await markConfirmed(cert, {
            contractAddress: cert.contractAddress,
            blockNumber,
            certificateVersion: state.data.version,
        });
        return res.status(200).json({
            success: true,
            message: 'Certificate recovered and confirmed from blockchain',
            data: cert,
        });
    }

    // Case 2: a transaction was broadcast earlier and may still be in the mempool
    if (cert.transactionHash) {
        const txState = await blockchainService.getTransactionState(cert.transactionHash);
        if (txState === 'PENDING') {
            return res.status(202).json({
                success: true,
                message: 'The issuance transaction is still pending on the network. Please retry in a minute.',
                data: cert,
            });
        }
        // REVERTED / NOT_FOUND (dropped) → safe to resend below
    }

    // Case 3: nothing on-chain — make sure the stored PDF is intact, then resend
    const pdfPath = resolveUploadPath(cert.pdfUrl);
    if (!pdfPath || !fs.existsSync(pdfPath) || sha256File(pdfPath) !== cert.certificateHash) {
        console.log(`[CertificateController] Stored PDF for ${cert.certificateNumber} missing or changed — rebuilding before resend`);
        const issuer = await Admin.findById(cert.issuedBy).select('name');
        const { pdfResult, pdfHash } = await buildCertificatePdf({
            application,
            certificateNumber: cert.certificateNumber,
            issuedByName: issuer?.name,
            issuedDate: cert.issuedDate,
        });
        cert.pdfUrl = pdfResult.pdfUrl;
        cert.qrCodeData = pdfResult.qrCodeData;
        cert.certificateHash = pdfHash;
        cert.verificationHash = pdfHash;
    }

    try {
        await blockchainService.checkWalletBalance();
    } catch (balanceError) {
        return res.status(400).json({ success: false, message: balanceError.message });
    }

    cert.transactionHash = null;
    cert.blockchainTxHash = null;
    return submitAndConfirm(cert, res);
};

/**
 * @desc    Generate certificate for approved application and register on Polygon Amoy Blockchain
 * @route   POST /api/certificates/generate/:applicationId
 * @access  Private (Admin / Medical Authority)
 *
 * Flow (pending-record-first):
 *   lock → validate → build PDF + hash → save Certificate{PENDING} → send tx
 *   → persist tx hash → wait → mark CONFIRMED → unlock
 * Any retry finds the PENDING/FAILED record and resumes instead of minting a new ID.
 */
const generateCertificate = async (req, res, next) => {
    const applicationId = req.params.applicationId;

    if (req.user.role !== 'ADMIN') {
        return res.status(403).json({
            success: false,
            message: 'Not authorized: Only Medical Authority / Admin can generate certificates',
        });
    }

    let lockAcquired = false;
    try {
        // DB-level lock: atomic, survives restarts, works across server instances
        const locked = await acquireGenerationLock(applicationId);
        if (!locked) {
            const exists = await Application.exists({ _id: applicationId });
            if (!exists) {
                return res.status(404).json({ success: false, message: 'Application not found' });
            }
            return res.status(409).json({
                success: false,
                message: 'Certificate generation is already in progress for this application. Please wait.',
            });
        }
        lockAcquired = true;

        const application = await Application.findById(applicationId)
            .populate('applicant', 'name email dateOfBirth gender address')
            .populate('assignedDoctor', 'name specialization hospital');

        if (application.status !== 'APPROVED') {
            return res.status(400).json({
                success: false,
                message: 'Application must be approved before generating certificate',
            });
        }

        const existingCert = await Certificate.findOne({ application: application._id }).sort({ createdAt: -1 });

        // B-3: a revoked certificate can be re-issued as a NEW certificate ID with
        // version + 1, linked to the old one. The revoked record stays untouched
        // (status 'revoked', chain status Revoked) so verification of it still says REVOKED.
        let reissue = null;
        if (existingCert) {
            if (existingCert.status === 'revoked' || existingCert.blockchainStatus === 'REVOKED') {
                const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
                if (!reason) {
                    return res.status(400).json({
                        success: false,
                        message: 'The certificate for this application was revoked. Provide a reason to re-issue a corrected certificate.',
                        data: existingCert,
                    });
                }
                reissue = {
                    replaces: existingCert._id,
                    version: (existingCert.certificateVersion || 1) + 1,
                    reason: reason.slice(0, 500),
                };
            } else if (existingCert.blockchainStatus === 'CONFIRMED') {
                return res.status(400).json({
                    success: false,
                    message: 'Certificate already generated and confirmed on blockchain',
                    data: existingCert,
                });
            } else {
                // PENDING / FAILED / legacy NONE → resume rather than mint a new certificate ID
                return await resumeIssuance(existingCert, application, res);
            }
        }

        // One valid certificate per person: refuse if the applicant already holds an
        // active certificate from a different application.
        const applicantId = application.applicant._id || application.applicant;
        const otherActive = await Certificate.findOne({
            user: applicantId,
            application: { $ne: application._id },
            status: 'active',
            blockchainStatus: { $in: ['CONFIRMED', 'PENDING'] },
        }).select('certificateNumber');
        if (otherActive) {
            return res.status(409).json({
                success: false,
                message: `The applicant already holds an active certificate (${otherActive.certificateNumber}). Revoke it before issuing another.`,
            });
        }

        // Fresh issuance — fail fast on gas before creating anything
        try {
            await blockchainService.checkWalletBalance();
        } catch (balanceError) {
            console.error('[CertificateController] Pre-flight wallet balance check failed:', balanceError.message);
            return res.status(400).json({ success: false, message: balanceError.message });
        }

        const certificateNumber = `UDID-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
        const issuedDate = new Date();
        const { pdfResult, pdfHash, certificateData } = await buildCertificatePdf({
            application,
            certificateNumber,
            issuedByName: req.user.name,
            issuedDate,
        });

        const doctorId = application.assignedDoctor
            ? (application.assignedDoctor._id || application.assignedDoctor).toString()
            : 'DOC-UNKNOWN';
        const hospitalId = req.user.institution || 'HOSP-SAKSHAM';

        let certificate;
        try {
            certificate = await Certificate.create({
                application: application._id,
                user: application.applicant._id || application.applicant,
                certificateNumber,
                disabilityType: certificateData.disabilityType,
                disabilityPercentage: certificateData.disabilityPercentage,
                issuedBy: req.user._id,
                issuedDate,
                validUntil: certificateData.validUntil,
                qrCodeData: pdfResult.qrCodeData,
                pdfUrl: pdfResult.pdfUrl,
                certificateHash: pdfHash,
                verificationHash: pdfHash,
                status: 'active',
                blockchainStatus: 'PENDING',
                contractAddress: process.env.CONTRACT_ADDRESS,
                blockchainNetwork: blockchainService.getNetworkLabel(),
                certificateVersion: reissue ? reissue.version : 1,
                replaces: reissue ? reissue.replaces : null,
                reissueReason: reissue ? reissue.reason : null,
                isVerified: false,
                onChainMeta: {
                    authorityId: req.user._id.toString(),
                    doctorId,
                    hospitalId,
                },
            });
        } catch (dbError) {
            // Nothing was sent on-chain yet — remove the orphan PDF
            try { fs.unlinkSync(pdfResult.filePath); } catch { /* ignore */ }
            throw dbError;
        }

        return await submitAndConfirm(certificate, res);
    } catch (error) {
        console.error('[CertificateController] Error generating certificate:', error);
        return next(error);
    } finally {
        if (lockAcquired) await releaseGenerationLock(applicationId);
    }
};

/**
 * @desc    Revoke certificate on blockchain and update database status
 * @route   PUT /api/certificates/:id/revoke
 * @access  Private (Admin / Medical Authority)
 */
const revokeCertificate = async (req, res, next) => {
    try {
        if (req.user.role !== 'ADMIN') {
            return res.status(403).json({
                success: false,
                message: 'Not authorized: Only Medical Authority / Admin can revoke certificates',
            });
        }

        const certificate = await Certificate.findById(req.params.id);
        if (!certificate) {
            return res.status(404).json({ success: false, message: 'Certificate not found' });
        }

        if (certificate.status === 'revoked') {
            return res.status(400).json({
                success: false,
                message: 'Certificate is already revoked',
                data: certificate,
            });
        }

        if (certificate.blockchainStatus !== 'CONFIRMED') {
            return res.status(400).json({
                success: false,
                message: `Only certificates confirmed on-chain can be revoked (current blockchain status: ${certificate.blockchainStatus}).`,
            });
        }

        const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
        if (!reason) {
            return res.status(400).json({
                success: false,
                message: 'A reason is required to revoke a certificate',
            });
        }

        // B-6: look at the chain first. If an earlier attempt revoked it on-chain but the
        // DB write failed, this call only needs to bring the registry back in sync.
        const chainState = await blockchainService.getOnChainState(certificate.certificateNumber, certificate.contractAddress);
        if (!chainState.available) {
            return res.status(503).json({
                success: false,
                message: 'Blockchain is currently unreachable. Please retry the revocation shortly.',
            });
        }
        if (!chainState.exists) {
            return res.status(409).json({
                success: false,
                message: 'This certificate was not found on-chain. Manual review required before it can be revoked.',
            });
        }

        let txResult = null;
        const alreadyRevokedOnChain = chainState.data?.status === 'Revoked';

        if (!alreadyRevokedOnChain) {
            console.log(`[CertificateController] Revoking certificate ${certificate.certificateNumber} on-chain...`);
            try {
                // Revoke on the contract the certificate was actually issued on
                txResult = await blockchainService.revokeCertificateOnChain(certificate.certificateNumber, certificate.contractAddress);
            } catch (chainErr) {
                console.error(`[CertificateController] On-chain revocation failed for ${certificate.certificateNumber}:`, chainErr.message);
                return res.status(502).json({
                    success: false,
                    message: `Blockchain revocation failed: ${chainErr.message}`,
                });
            }
        } else {
            console.warn(`[CertificateController] ${certificate.certificateNumber} is already revoked on-chain — syncing registry only`);
        }

        // Update MongoDB status (preserve records, do NOT delete!). Retried, because the
        // chain is already revoked at this point and the DB must follow it.
        certificate.status = 'revoked';
        certificate.blockchainStatus = 'REVOKED';
        if (txResult) certificate.revocationTxHash = txResult.transactionHash;
        certificate.revokedAt = certificate.revokedAt || new Date();
        certificate.revocationReason = reason.slice(0, 500);
        certificate.revokedBy = req.user._id;

        let saved = false;
        let lastError = null;
        for (let attempt = 1; attempt <= 3 && !saved; attempt++) {
            try {
                await certificate.save();
                saved = true;
            } catch (dbErr) {
                lastError = dbErr;
                console.error(`[CertificateController] DB update after revocation failed (attempt ${attempt}/3):`, dbErr.message);
                await new Promise((r) => setTimeout(r, 500 * attempt));
            }
        }
        if (!saved) {
            return res.status(500).json({
                success: false,
                message: `The certificate is revoked on the blockchain, but the registry could not be updated (${lastError?.message}). Click Revoke again to sync it.`,
            });
        }

        console.log(`[CertificateController] 🎉 Certificate ${certificate.certificateNumber} revoked. Tx: ${certificate.revocationTxHash || '(synced from chain)'}`);
        notifySafely(() => notifyCertificateEvent(certificate, 'REVOKED'), `Certificate revoked email (${certificate.certificateNumber})`);

        return res.json({
            success: true,
            message: alreadyRevokedOnChain
                ? 'Certificate was already revoked on the blockchain — registry status synced'
                : 'Certificate successfully revoked on blockchain and registry',
            data: certificate,
        });
    } catch (error) {
        console.error('[CertificateController] Error revoking certificate:', error);
        next(error);
    }
};

/**
 * @desc    Get current user's certificates (only those actually issued on-chain)
 * @route   GET /api/certificates/my
 * @access  Private (PwD User)
 */
const getMyCertificates = async (req, res, next) => {
    try {
        const certificates = await Certificate.find({
            user: req.user._id,
            blockchainStatus: { $in: ISSUED_STATES },
        })
            .populate('application', 'disabilityType status')
            .populate('issuedBy', 'name institution designation')
            .sort({ createdAt: -1 });

        res.json({
            success: true,
            count: certificates.length,
            data: certificates,
        });
    } catch (error) {
        next(error);
    }
};

/**
 * @desc    Download certificate PDF
 * @route   GET /api/certificates/:id/download
 * @access  Private — the certificate holder, the doctor who assessed it, or an admin
 */
const downloadCertificate = async (req, res, next) => {
    try {
        const certificate = await Certificate.findById(req.params.id)
            .populate('application', 'assignedDoctor');

        if (!certificate) {
            return res.status(404).json({ success: false, message: 'Certificate not found' });
        }

        const userId = req.user._id.toString();
        const isIssued = ISSUED_STATES.includes(certificate.blockchainStatus);
        let allowed = false;

        if (req.user.role === 'ADMIN') {
            allowed = true;
        } else if (req.user.role === 'PWD_USER') {
            allowed = isIssued && certificate.user.toString() === userId;
        } else if (req.user.role === 'DOCTOR') {
            const assessingDoctor = certificate.application?.assignedDoctor;
            allowed = isIssued && Boolean(assessingDoctor) && assessingDoctor.toString() === userId;
        }

        if (!allowed) {
            return res.status(403).json({ success: false, message: 'Not authorized to download this certificate' });
        }

        const filePath = resolveUploadPath(certificate.pdfUrl);
        if (!filePath || !fs.existsSync(filePath)) {
            return res.status(404).json({ success: false, message: 'Certificate file not found on server' });
        }

        res.download(filePath, `certificate-${certificate.certificateNumber}.pdf`);
    } catch (error) {
        next(error);
    }
};

/**
 * @desc    Public Certificate Verification Engine
 * @route   GET /api/certificates/verify/:certificateNumber
 *          GET /api/certificates/verify/hash/:hash   (holder-side check: SHA-256 of the PDF in hand)
 * @access  Public (No Auth Required)
 */
const verifyCertificate = async (req, res) => {
    try {
        const byHash = Boolean(req.params.hash);
        const rawIdentifier = req.params.hash || req.params.certificateId || req.params.certificateNumber;

        // 1. Sanitize & Validate Input Identifier
        if (!rawIdentifier || typeof rawIdentifier !== 'string' || rawIdentifier.trim().length === 0) {
            return res.json({
                success: false,
                verificationStatus: 'INVALID',
                message: 'Invalid certificate identifier provided.',
            });
        }

        const identifier = rawIdentifier.trim();
        if (byHash && !/^[0-9a-fA-F]{64}$/.test(identifier)) {
            return res.json({
                success: false,
                verificationStatus: 'INVALID',
                message: 'Invalid SHA-256 hash provided.',
            });
        }

        // 2. Fetch Certificate from MongoDB
        const query = byHash
            ? { $or: [{ certificateHash: identifier.toLowerCase() }, { verificationHash: identifier.toLowerCase() }] }
            : { $or: [{ certificateNumber: identifier }, { verificationHash: identifier }, { certificateHash: identifier }] };

        const certificate = await Certificate.findOne(query)
            .populate('user', 'name')
            .populate('issuedBy', 'name institution designation')
            .populate('application', 'disabilityType assignedDoctor applicantName');

        // Records still being issued (PENDING/FAILED) are not certificates yet
        if (!certificate || !ISSUED_STATES.includes(certificate.blockchainStatus)) {
            return res.json({
                success: false,
                verificationStatus: 'NOT_FOUND',
                matchedBy: byHash ? 'DOCUMENT_HASH' : 'CERTIFICATE_ID',
                message: byHash
                    ? 'This PDF does not match any certificate issued on the platform. It may be forged or modified.'
                    : 'Certificate not found in platform database.',
            });
        }

        // Assessing doctor (doctors live in the Doctor collection)
        let doctorName = 'N/A';
        if (certificate.application?.assignedDoctor) {
            const doctorObj = await Doctor.findById(certificate.application.assignedDoctor).select('name');
            if (doctorObj) doctorName = doctorObj.name;
        }

        const issuingAuthority = certificate.issuedBy?.institution || certificate.issuedBy?.name || 'Medical Authority';

        // 3. Compute fresh SHA-256 of the stored PDF (path-traversal safe)
        let freshPdfHash = null;
        let pdfReadError = false;
        const pdfPath = resolveUploadPath(certificate.pdfUrl);
        if (!pdfPath) {
            if (certificate.pdfUrl) console.error(`[VerifyCertificate] Path traversal blocked for ${certificate.pdfUrl}`);
            pdfReadError = true;
        } else {
            try {
                if (fs.existsSync(pdfPath)) {
                    freshPdfHash = sha256File(pdfPath);
                } else {
                    pdfReadError = true;
                }
            } catch (err) {
                console.error(`[VerifyCertificate] Error reading PDF file for ${certificate.certificateNumber}:`, err.message);
                pdfReadError = true;
            }
        }

        // 4. On-chain record, read from the contract this certificate was issued on
        const chainResponse = await blockchainService.getOnChainState(certificate.certificateNumber, certificate.contractAddress);

        // 5. Verdict
        let verificationStatus = 'INVALID';
        let statusReason = '';

        if (!chainResponse.available) {
            verificationStatus = 'BLOCKCHAIN_UNAVAILABLE';
            statusReason = 'Blockchain node or RPC endpoint is temporarily unavailable.';
        } else if (!chainResponse.exists) {
            verificationStatus = 'NOT_FOUND';
            statusReason = 'Certificate metadata not found on blockchain registry.';
        } else {
            const onChainCert = chainResponse.data;
            const dbHash = String(certificate.certificateHash || certificate.verificationHash || '').trim().toLowerCase();
            const chainHash = String(onChainCert.certificateHash || '').trim().toLowerCase();
            const pdfHash = String(freshPdfHash || '').trim().toLowerCase();

            // B-9: revocation is decided first. A revoked certificate is invalid whatever
            // state its stored PDF is in, and "REVOKED" is the useful answer for a verifier.
            if (onChainCert.status === 'Revoked' || certificate.status === 'revoked') {
                verificationStatus = 'REVOKED';
                statusReason = certificate.supersededBy
                    ? 'This certificate has been revoked and replaced by a newer version. Ask the holder for the current certificate.'
                    : 'Certificate has been officially revoked by the Medical Authority.';
            } else if (dbHash !== chainHash) {
                verificationStatus = 'HASH_MISMATCH';
                statusReason = 'Database hash does not match the immutable on-chain certificate hash.';
            } else if (pdfReadError || !freshPdfHash || pdfHash !== chainHash) {
                verificationStatus = 'TAMPERED';
                statusReason = 'Certificate PDF content has been modified or corrupted.';
            } else if (onChainCert.status === 'Active' && certificate.status === 'active') {
                verificationStatus = 'VERIFIED';
                statusReason = byHash
                    ? 'The uploaded PDF is an authentic, unmodified certificate verified against the Polygon Amoy blockchain.'
                    : 'Certificate is authentic, valid, and verified against Polygon Amoy blockchain.';
            } else {
                verificationStatus = 'INVALID';
                statusReason = 'Inconsistent certificate state detected.';
            }
        }

        // 6. Safe payload — no raw PII. The holder name is masked (e.g. "P*****h S***a")
        // so a verifier can match it against the person presenting the certificate.
        const holderName = certificate.application?.applicantName || certificate.user?.name;
        return res.json({
            success: true,
            verificationStatus,
            matchedBy: byHash ? 'DOCUMENT_HASH' : 'CERTIFICATE_ID',
            message: statusReason,
            certificateId: certificate.certificateNumber,
            holderNameMasked: maskName(holderName),
            disabilityCategory: certificate.disabilityType,
            disabilityPercentage: certificate.disabilityPercentage,
            issueDate: certificate.issuedDate,
            issuingAuthority,
            assessingDoctor: doctorName,
            blockchainStatus: certificate.blockchainStatus,
            transactionHash: certificate.transactionHash || certificate.blockchainTxHash,
            contractAddress: certificate.contractAddress || process.env.CONTRACT_ADDRESS,
            blockchainNetwork: certificate.blockchainNetwork || 'polygon-amoy',
            version: certificate.certificateVersion || 1,
            validUntil: certificate.validUntil || null,
            revokedAt: certificate.status === 'revoked' ? certificate.revokedAt : null,
            isSuperseded: Boolean(certificate.supersededBy),
        });
    } catch (error) {
        console.error('[VerifyCertificate] Unexpected error during verification:', error);
        return res.status(500).json({
            success: false,
            verificationStatus: 'INVALID',
            message: 'Internal server error during verification process.',
        });
    }
};

/**
 * @desc    Get all certificates (Admin) — includes PENDING/FAILED records so they can be retried
 * @route   GET /api/certificates
 * @access  Private (Admin)
 */
const getAllCertificates = async (req, res, next) => {
    try {
        const certificates = await Certificate.find()
            .populate('user', 'name email')
            .populate('issuedBy', 'name institution')
            .sort({ createdAt: -1 });

        res.json({
            success: true,
            count: certificates.length,
            data: certificates,
        });
    } catch (error) {
        next(error);
    }
};

/**
 * @desc    All certificate records of one application, newest first (includes revoked
 *          predecessors and PENDING/FAILED attempts) — drives the admin issue/re-issue panel
 * @route   GET /api/certificates/application/:applicationId
 * @access  Private (Admin)
 */
const getCertificatesForApplication = async (req, res, next) => {
    try {
        const certificates = await Certificate.find({ application: req.params.applicationId })
            .populate('issuedBy', 'name institution')
            .populate('revokedBy', 'name')
            .sort({ createdAt: -1 });

        res.json({
            success: true,
            count: certificates.length,
            data: certificates,
        });
    } catch (error) {
        next(error);
    }
};

module.exports = {
    generateCertificate,
    revokeCertificate,
    getCertificatesForApplication,
    getMyCertificates,
    downloadCertificate,
    verifyCertificate,
    getAllCertificates,
    maskName,
};
