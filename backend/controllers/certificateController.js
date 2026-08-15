const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const Certificate = require('../models/Certificate');
const Application = require('../models/Application');
const User = require('../models/User');
const generateCertificatePDF = require('../utils/generateCertificate');
const blockchainService = require('../services/blockchainService');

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
    try {
        // 1. Verify user authorization (Admin / Medical Authority)
        if (req.user.role !== 'ADMIN') {
            return res.status(403).json({
                success: false,
                message: 'Not authorized: Only Medical Authority / Admin can generate certificates',
            });
        }

        // 2. Retrieve application
        const application = await Application.findById(req.params.applicationId)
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

        // 5. Create / Reuse Certificate Number
        const certificateNumber = existingCert
            ? existingCert.certificateNumber
            : `UDID-${Date.now()}-${Math.random().toString(36).substr(2, 6).toUpperCase()}`;

        // 6. Prepare payload for PDF generation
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

        // 7. Generate PDF file
        const pdfResult = await generateCertificatePDF(certificateData);

        // 8. Compute SHA-256 hash of the final PDF file buffer
        const pdfBuffer = fs.readFileSync(pdfResult.filePath);
        const pdfSha256Hash = crypto.createHash('sha256').update(pdfBuffer).digest('hex');

        console.log(`[CertificateController] Calculated PDF SHA-256 Hash for ${certificateNumber}: ${pdfSha256Hash}`);

        // 9. Save/Update initial MongoDB record as PENDING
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
                blockchainStatus: 'PENDING',
                isVerified: false,
            });
        } else {
            certificate.certificateHash = pdfSha256Hash;
            certificate.verificationHash = pdfSha256Hash;
            certificate.pdfUrl = pdfResult.pdfUrl;
            certificate.qrCodeData = pdfResult.qrCodeData;
            certificate.blockchainStatus = 'PENDING';
            await certificate.save();
        }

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

        // 11. Issue Certificate on Polygon Amoy Blockchain & wait for confirmation
        let txResult;
        try {
            txResult = await blockchainService.issueCertificateOnChain(chainParams);
        } catch (chainError) {
            console.error(`[CertificateController] Blockchain transaction failed for ${certificateNumber}:`, chainError.message);

            certificate.blockchainStatus = 'FAILED';
            await certificate.save();

            return res.status(500).json({
                success: false,
                message: `Blockchain issuance failed: ${chainError.message}`,
                data: certificate,
            });
        }

        // 12. Save confirmed transaction details to MongoDB record
        certificate.transactionHash = txResult.transactionHash;
        certificate.blockchainTxHash = txResult.transactionHash;
        certificate.contractAddress = txResult.contractAddress;
        certificate.certificateHash = pdfSha256Hash;
        certificate.verificationHash = pdfSha256Hash;
        certificate.blockchainStatus = 'CONFIRMED';
        certificate.blockchainNetwork = txResult.network || 'polygon-amoy';
        certificate.blockchainBlockNumber = txResult.blockNumber || 0;
        certificate.certificateVersion = txResult.certificateVersion || 1;
        certificate.isVerified = true;

        await certificate.save();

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
 * @desc    Verify certificate by certificateNumber or hash (Public route)
 * @route   GET /api/certificates/verify/:certificateNumber
 * @access  Public
 */
const verifyCertificate = async (req, res, next) => {
    try {
        const identifier = req.params.certificateNumber || req.params.hash;

        const certificate = await Certificate.findOne({
            $or: [
                { certificateNumber: identifier },
                { verificationHash: identifier },
                { certificateHash: identifier },
            ],
        })
            .populate('user', 'name')
            .populate('issuedBy', 'name institution designation');

        if (!certificate) {
            return res.json({
                success: false,
                verified: false,
                message: 'Certificate not found — verification failed',
            });
        }

        const rawName = certificate.user?.name || 'Applicant';
        const maskedApplicantName = maskName(rawName);

        // Optional on-chain status verification
        let isOnChainValid = false;
        try {
            isOnChainValid = await blockchainService.isCertificateValidOnChain(certificate.certificateNumber);
        } catch (e) {
            console.warn(`[VerifyCertificate] On-chain check error: ${e.message}`);
        }

        res.json({
            success: true,
            verified: true,
            message: 'Certificate verified successfully',
            data: {
                certificateNumber: certificate.certificateNumber,
                issuedDate: certificate.issuedDate,
                status: certificate.status || 'active',
                maskedApplicantName,
                holderName: maskedApplicantName,
                disabilityType: certificate.disabilityType,
                disabilityPercentage: certificate.disabilityPercentage,
                verificationHash: certificate.verificationHash || certificate.certificateHash,
                certificateHash: certificate.certificateHash,
                validUntil: certificate.validUntil,
                issuedBy: certificate.issuedBy?.name,
                institution: certificate.issuedBy?.institution,
                blockchainTxHash: certificate.transactionHash || certificate.blockchainTxHash,
                transactionHash: certificate.transactionHash || certificate.blockchainTxHash,
                contractAddress: certificate.contractAddress,
                blockchainStatus: certificate.blockchainStatus,
                blockchainNetwork: certificate.blockchainNetwork,
                blockchainBlockNumber: certificate.blockchainBlockNumber,
                certificateVersion: certificate.certificateVersion,
                isOnChain: certificate.blockchainStatus === 'CONFIRMED' || isOnChainValid,
                isOnChainValid,
            },
        });
    } catch (error) {
        next(error);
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
    getMyCertificates,
    downloadCertificate,
    verifyCertificate,
    getAllCertificates,
};
