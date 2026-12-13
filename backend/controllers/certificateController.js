const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const Certificate = require('../models/Certificate');
const Application = require('../models/Application');
const User = require('../models/User');
const Admin = require('../models/Admin');
const generateCertificatePDF = require('../utils/generateCertificate');
const blockchainService = require('../services/blockchainService');

// In-memory mutex lock map to prevent concurrent duplicate generation requests for the same applicationId
const activeGenerations = new Set();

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

/**
 * @desc    Generate certificate for approved application and register on Polygon Amoy Blockchain
 * @route   POST /api/certificates/generate/:applicationId
 * @access  Private (Admin / Medical Authority)
 */
const generateCertificate = async (req, res, next) => {
    const applicationId = req.params.applicationId;

    // Concurrency Lock Check: Prevent simultaneous duplicate requests for same application
    if (activeGenerations.has(applicationId)) {
        return res.status(429).json({
            success: false,
            message: 'Certificate generation is already in progress for this application. Please wait.',
        });
    }

    activeGenerations.add(applicationId);

    try {
        // 1. Verify user authorization (Admin / Medical Authority)
        if (req.user.role !== 'ADMIN') {
            return res.status(403).json({
                success: false,
                message: 'Not authorized: Only Medical Authority / Admin can generate certificates',
            });
        }

        // 2. Retrieve application
        const application = await Application.findById(applicationId)
            .populate('applicant', 'name email dateOfBirth gender address')
            .populate('assignedDoctor', 'name specialization institution');

        if (!application) {
            return res.status(404).json({
                success: false,
                message: 'Application not found',
            });
        }

        // 3. Verify application is APPROVED
        if (application.status !== 'APPROVED') {
            return res.status(400).json({
                success: false,
                message: 'Application must be approved before generating certificate',
            });
        }

        // 4. Check for existing certificate record (Idempotency & Failure Recovery)
        let existingCert = await Certificate.findOne({ application: application._id });

        if (existingCert) {
            // Case A: Certificate already fully confirmed on blockchain
            if (existingCert.blockchainStatus === 'CONFIRMED') {
                return res.status(400).json({
                    success: false,
                    message: 'Certificate already generated and confirmed on blockchain',
                    data: existingCert,
                });
            }

            // Case B: Certificate exists in DB but failed/pending on blockchain — Check on-chain recovery
            console.log(`[CertificateController] Existing certificate ${existingCert.certificateNumber} found with status ${existingCert.blockchainStatus}. Checking on-chain status...`);
            const existsOnChain = await blockchainService.checkCertificateExistsOnChain(existingCert.certificateNumber);

            if (existsOnChain) {
                console.log(`[CertificateController] Certificate ${existingCert.certificateNumber} verified on-chain! Updating MongoDB record...`);
                const onChainData = await blockchainService.getCertificateFromChain(existingCert.certificateNumber);

                existingCert.blockchainStatus = 'CONFIRMED';
                existingCert.transactionHash = existingCert.transactionHash || existingCert.blockchainTxHash || 'EXISTING_ON_CHAIN';
                existingCert.blockchainTxHash = existingCert.transactionHash;
                existingCert.contractAddress = existingCert.contractAddress || process.env.CONTRACT_ADDRESS;
                existingCert.blockchainNetwork = process.env.BLOCKCHAIN_NETWORK || 'polygon-amoy';
                existingCert.certificateVersion = onChainData.version || 1;
                existingCert.isVerified = true;
                await existingCert.save();

                return res.status(200).json({
                    success: true,
                    message: 'Certificate recovered and confirmed from blockchain',
                    data: existingCert,
                });
            }
        }

        // 5. Pre-flight Blockchain Wallet Balance Check (fail fast before generating PDF or DB records)
        try {
            await blockchainService.checkWalletBalance();
        } catch (balanceError) {
            console.error('[CertificateController] Pre-flight wallet balance check failed:', balanceError.message);
            return res.status(400).json({
                success: false,
                message: balanceError.message,
            });
        }

        // 6. Create / Reuse Certificate Number
        const certificateNumber = existingCert
            ? existingCert.certificateNumber
            : `UDID-${Date.now()}-${Math.random().toString(36).substr(2, 6).toUpperCase()}`;

        // 7. Prepare payload for PDF generation
        const certificateData = {
            certificateNumber,
            applicantId: application.applicant._id || application.applicant,
            applicantName: application.applicantName || application.applicant.name,
            dateOfBirth: application.dateOfBirth || application.applicant.dateOfBirth,
            gender: application.gender || application.applicant.gender,
            address: application.address || application.applicant.address,
            disabilityType: application.doctorEvaluation?.disabilityType || application.disabilityType,
            disabilityPercentage: application.doctorEvaluation?.disabilityPercentage || 0,
            doctorName: application.assignedDoctor?.name,
            issuedByName: req.user.name,
            issuedDate: new Date(),
            validUntil: null,
        };

        // Temporary placeholder for PDF embedding before computation
        certificateData.certificateHash = `PENDING-SHA256-${certificateNumber}`;

        // 8. Generate PDF file
        const pdfResult = await generateCertificatePDF(certificateData);

        // 9. Compute SHA-256 hash of the final PDF file buffer
        const pdfBuffer = fs.readFileSync(pdfResult.filePath);
        const pdfSha256Hash = crypto.createHash('sha256').update(pdfBuffer).digest('hex');

        console.log(`[CertificateController] Calculated PDF SHA-256 Hash for ${certificateNumber}: ${pdfSha256Hash}`);

        // 10. Prepare Non-Sensitive Blockchain Parameters (Zero PII!)
        const doctorId = application.assignedDoctor
            ? (application.assignedDoctor._id ? application.assignedDoctor._id.toString() : application.assignedDoctor.toString())
            : 'DOC-UNKNOWN';

        const hospitalId = application.hospitalId || application.assignedDoctor?.institution || req.user.institution || 'HOSP-SAKSHAM';

        const chainParams = {
            certificateId: certificateNumber,
            certificateHash: pdfSha256Hash,
            authorityId: req.user._id.toString(),
            doctorId,
            hospitalId,
            disabilityCategory: certificateData.disabilityType,
            disabilityPercentage: certificateData.disabilityPercentage,
            version: 1,
        };

        // 11. Issue Certificate on Polygon Amoy Blockchain & wait for confirmation BEFORE persisting to MongoDB
        let txResult;
        try {
            txResult = await blockchainService.issueCertificateOnChain(chainParams);
        } catch (chainError) {
            console.error(`[CertificateController] Blockchain transaction failed for ${certificateNumber}:`, chainError.message);

            // Rollback: remove generated PDF so no orphan file remains when on-chain issuance fails
            try {
                if (pdfResult?.filePath && fs.existsSync(pdfResult.filePath)) {
                    fs.unlinkSync(pdfResult.filePath);
                }
            } catch (unlinkErr) {
                console.warn(`[CertificateController] Failed to clean up PDF ${pdfResult?.filePath}:`, unlinkErr.message);
            }

            const isBalanceError = /insufficient|gas tokens/i.test(chainError.message);
            return res.status(isBalanceError ? 400 : 500).json({
                success: false,
                message: `Certificate was not generated because blockchain issuance failed: ${chainError.message}`,
            });
        }

        // 12. Persist confirmed certificate record to MongoDB ONLY AFTER blockchain confirmation
        let certificate = existingCert;
        if (!certificate) {
            certificate = await Certificate.create({
                application: application._id,
                user: application.applicant._id || application.applicant,
                certificateNumber,
                disabilityType: certificateData.disabilityType,
                disabilityPercentage: certificateData.disabilityPercentage,
                issuedBy: req.user._id,
                issuedDate: certificateData.issuedDate,
                validUntil: certificateData.validUntil,
                qrCodeData: pdfResult.qrCodeData,
                pdfUrl: pdfResult.pdfUrl,
                certificateHash: pdfSha256Hash,
                verificationHash: pdfSha256Hash,
                status: 'active',
                transactionHash: txResult.transactionHash,
                blockchainTxHash: txResult.transactionHash,
                contractAddress: txResult.contractAddress,
                blockchainStatus: 'CONFIRMED',
                blockchainNetwork: txResult.network || 'polygon-amoy',
                blockchainBlockNumber: txResult.blockNumber || 0,
                certificateVersion: txResult.certificateVersion || 1,
                isVerified: true,
            });
        } else {
            certificate.pdfUrl = pdfResult.pdfUrl;
            certificate.qrCodeData = pdfResult.qrCodeData;
            certificate.transactionHash = txResult.transactionHash;
            certificate.blockchainTxHash = txResult.transactionHash;
            certificate.contractAddress = txResult.contractAddress;
            certificate.certificateHash = pdfSha256Hash;
            certificate.verificationHash = pdfSha256Hash;
            certificate.status = 'active';
            certificate.blockchainStatus = 'CONFIRMED';
            certificate.blockchainNetwork = txResult.network || 'polygon-amoy';
            certificate.blockchainBlockNumber = txResult.blockNumber || 0;
            certificate.certificateVersion = txResult.certificateVersion || 1;
            certificate.isVerified = true;
            await certificate.save();
        }

        console.log(`[CertificateController] 🎉 Certificate ${certificateNumber} successfully issued and confirmed on-chain! Tx: ${txResult.transactionHash}`);

        // 13. Return success response ONLY AFTER blockchain confirmation
        return res.status(201).json({
            success: true,
            message: 'Certificate generated and confirmed on Polygon Amoy blockchain successfully',
            data: certificate,
        });
    } catch (error) {
        console.error('[CertificateController] Error generating certificate:', error);
        next(error);
    } finally {
        activeGenerations.delete(applicationId);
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
            return res.status(404).json({
                success: false,
                message: 'Certificate not found',
            });
        }

        if (certificate.status === 'revoked') {
            return res.status(400).json({
                success: false,
                message: 'Certificate is already revoked',
                data: certificate,
            });
        }

        console.log(`[CertificateController] Revoking certificate ${certificate.certificateNumber} on-chain...`);

        // Revoke on-chain via BlockchainService
        let txResult;
        try {
            txResult = await blockchainService.revokeCertificateOnChain(certificate.certificateNumber);
        } catch (chainErr) {
            console.error(`[CertificateController] On-chain revocation failed for ${certificate.certificateNumber}:`, chainErr.message);
            return res.status(500).json({
                success: false,
                message: `Blockchain revocation failed: ${chainErr.message}`,
            });
        }

        // Update MongoDB status (preserve records, do NOT delete!)
        certificate.status = 'revoked';
        certificate.blockchainStatus = 'REVOKED';
        await certificate.save();

        console.log(`[CertificateController] 🎉 Certificate ${certificate.certificateNumber} successfully revoked! Tx: ${txResult.transactionHash}`);

        return res.json({
            success: true,
            message: 'Certificate successfully revoked on blockchain and registry',
            data: certificate,
        });
    } catch (error) {
        console.error('[CertificateController] Error revoking certificate:', error);
        next(error);
    }
};

/**
 * @desc    Get current user's certificates
 * @route   GET /api/certificates/my
 * @access  Private (PwD User)
 */
const getMyCertificates = async (req, res, next) => {
    try {
        const certificates = await Certificate.find({ user: req.user._id })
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
 * @access  Private
 */
const downloadCertificate = async (req, res, next) => {
    try {
        const certificate = await Certificate.findById(req.params.id);

        if (!certificate) {
            return res.status(404).json({
                success: false,
                message: 'Certificate not found',
            });
        }

        if (
            req.user.role === 'PWD_USER' &&
            certificate.user.toString() !== req.user._id.toString()
        ) {
            return res.status(403).json({
                success: false,
                message: 'Not authorized to download this certificate',
            });
        }

        const filePath = path.join(__dirname, '..', certificate.pdfUrl);

        res.download(filePath, `certificate-${certificate.certificateNumber}.pdf`);
    } catch (error) {
        next(error);
    }
};

/**
 * @desc    Public Certificate Verification Engine
 * @route   GET /api/certificates/verify/:certificateId
 * @access  Public (No Auth Required)
 */
const verifyCertificate = async (req, res, next) => {
    try {
        const rawIdentifier = req.params.certificateId || req.params.certificateNumber || req.params.hash;

        // 1. Sanitize & Validate Input Identifier
        if (!rawIdentifier || typeof rawIdentifier !== 'string' || rawIdentifier.trim().length === 0) {
            return res.json({
                success: false,
                verificationStatus: 'INVALID',
                message: 'Invalid certificate identifier provided.',
            });
        }

        const identifier = rawIdentifier.trim();

        // 2. Fetch Certificate from MongoDB
        const certificate = await Certificate.findOne({
            $or: [
                { certificateNumber: identifier },
                { verificationHash: identifier },
                { certificateHash: identifier },
            ],
        })
            .populate('user', 'name')
            .populate('issuedBy', 'name institution designation')
            .populate('application', 'disabilityType assignedDoctor');

        if (!certificate) {
            return res.json({
                success: false,
                verificationStatus: 'NOT_FOUND',
                message: 'Certificate not found in platform database.',
            });
        }

        // Determine assessing doctor name cleanly
        let doctorName = 'N/A';
        if (certificate.application && certificate.application.assignedDoctor) {
            const doctorObj = await User.findById(certificate.application.assignedDoctor).select('name');
            if (doctorObj) doctorName = doctorObj.name;
        }

        // Determine issuing authority name
        const issuingAuthority = certificate.issuedBy?.institution || certificate.issuedBy?.name || 'Medical Authority';

        // 3. Obtain stored certificate PDF and compute fresh SHA-256 hash from PDF bytes on disk
        let freshPdfHash = null;
        let pdfReadError = false;

        if (certificate.pdfUrl) {
            try {
                // Path Traversal Security Check: Ensure safe file path resolution relative to uploads directory
                const baseUploadsDir = path.resolve(__dirname, '..', 'uploads');
                const relativePdfPath = certificate.pdfUrl.startsWith('/') ? certificate.pdfUrl.slice(1) : certificate.pdfUrl;
                const pdfPath = path.resolve(__dirname, '..', relativePdfPath);

                if (!pdfPath.startsWith(baseUploadsDir)) {
                    console.error(`[VerifyCertificate] Path traversal blocked for path: ${pdfPath}`);
                    pdfReadError = true;
                } else if (fs.existsSync(pdfPath)) {
                    const pdfBytes = fs.readFileSync(pdfPath);
                    freshPdfHash = crypto.createHash('sha256').update(pdfBytes).digest('hex');
                } else {
                    pdfReadError = true;
                }
            } catch (err) {
                console.error(`[VerifyCertificate] Error reading PDF file for ${certificate.certificateNumber}:`, err.message);
                pdfReadError = true;
            }
        } else {
            pdfReadError = true;
        }

        // 4. Retrieve corresponding certificate metadata from blockchain via dedicated service
        const chainResponse = await blockchainService.fetchCertificateVerificationFromChain(certificate.certificateNumber);

        // 5. Evaluate Verification Status according to exact specifications
        let verificationStatus = 'INVALID';
        let statusReason = '';

        if (!chainResponse.available) {
            // Case 1: RPC / Blockchain query failed or is unavailable
            verificationStatus = 'BLOCKCHAIN_UNAVAILABLE';
            statusReason = 'Blockchain node or RPC endpoint is temporarily unavailable.';
        } else if (!chainResponse.exists) {
            // Case 2: Certificate record does not exist on blockchain
            verificationStatus = 'NOT_FOUND';
            statusReason = 'Certificate metadata not found on blockchain registry.';
        } else {
            const onChainCert = chainResponse.data;

            // Normalize hashes for strict lower-case hex comparison
            const dbHash = String(certificate.certificateHash || certificate.verificationHash || '').trim().toLowerCase();
            const chainHash = String(onChainCert.certificateHash || '').trim().toLowerCase();
            const pdfHash = String(freshPdfHash || '').trim().toLowerCase();

            if (dbHash !== chainHash) {
                // Case 3: MongoDB certificateHash and Blockchain certificateHash do not match
                verificationStatus = 'HASH_MISMATCH';
                statusReason = 'Database hash does not match the immutable on-chain certificate hash.';
            } else if (pdfReadError || !freshPdfHash || pdfHash !== chainHash) {
                // Case 4: Fresh PDF hash does not match the on-chain hash
                verificationStatus = 'TAMPERED';
                statusReason = 'Certificate PDF content has been modified or corrupted.';
            } else if (onChainCert.status === 'Revoked' || certificate.status === 'revoked') {
                // Case 5: Certificate status is Revoked
                verificationStatus = 'REVOKED';
                statusReason = 'Certificate has been officially revoked by the Medical Authority.';
            } else if (dbHash === chainHash && pdfHash === chainHash && onChainCert.status === 'Active' && certificate.status === 'active') {
                // Case 6: Fully Verified
                verificationStatus = 'VERIFIED';
                statusReason = 'Certificate is authentic, valid, and verified against Polygon Amoy blockchain.';
            } else {
                verificationStatus = 'INVALID';
                statusReason = 'Inconsistent certificate state detected.';
            }
        }

        // 6. Return ONLY Safe Verification Payload (ZERO PII!)
        return res.json({
            success: true,
            verificationStatus,
            message: statusReason,
            certificateId: certificate.certificateNumber,
            disabilityCategory: certificate.disabilityType,
            disabilityPercentage: certificate.disabilityPercentage,
            issueDate: certificate.issuedDate,
            issuingAuthority,
            assessingDoctor: doctorName,
            blockchainStatus: certificate.blockchainStatus || 'CONFIRMED',
            transactionHash: certificate.transactionHash || certificate.blockchainTxHash,
            contractAddress: certificate.contractAddress || process.env.CONTRACT_ADDRESS,
            blockchainNetwork: certificate.blockchainNetwork || 'polygon-amoy',
            version: certificate.certificateVersion || 1,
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
 * @desc    Get all certificates (Admin)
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

module.exports = {
    generateCertificate,
    revokeCertificate,
    getMyCertificates,
    downloadCertificate,
    verifyCertificate,
    getAllCertificates,
};
