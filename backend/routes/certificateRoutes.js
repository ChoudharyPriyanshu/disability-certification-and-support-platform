const express = require('express');
const router = express.Router();
const rateLimit = require('express-rate-limit');
const {
    generateCertificate,
    revokeCertificate,
    getMyCertificates,
    downloadCertificate,
    verifyCertificate,
    getAllCertificates,
    getCertificatesForApplication,
} = require('../controllers/certificateController');
const { protect, authorize } = require('../middleware/auth');

// Rate limiter for public verification endpoint (100 requests per 15 mins per IP)
const publicVerifyLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 100,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
        success: false,
        verificationStatus: 'INVALID',
        message: 'Too many verification attempts from this IP. Please try again later.',
    },
});

// Public verification routes (supports certificate number or hash)
router.get('/verify/:certificateNumber', publicVerifyLimiter, verifyCertificate);
router.get('/verify/hash/:hash', publicVerifyLimiter, verifyCertificate);

// PwD user routes
router.get('/my', protect, authorize('PWD_USER'), getMyCertificates);
router.get('/:id/download', protect, downloadCertificate);

// Admin / Medical Authority routes
router.post('/generate/:applicationId', protect, authorize('ADMIN'), generateCertificate);
router.put('/:id/revoke', protect, authorize('ADMIN'), revokeCertificate);
router.get('/application/:applicationId', protect, authorize('ADMIN'), getCertificatesForApplication);
router.get('/', protect, authorize('ADMIN'), getAllCertificates);

module.exports = router;
