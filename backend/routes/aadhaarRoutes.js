const express = require('express');
const rateLimit = require('express-rate-limit');
const router = express.Router();
const { protect, authorize, optionalAuth } = require('../middleware/auth');
const {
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
} = require('../controllers/aadhaarController');

// Verification decrypts and checks a signature for every request — keep it tightly limited
const verifyLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 10,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
        success: false,
        code: 'RATE_LIMITED',
        message: 'Too many verification attempts. Please try again after 15 minutes.',
    },
});

// Applicant
router.get('/offline-ekyc/availability', getAvailability);
router.post('/offline-ekyc/verify', verifyLimiter, optionalAuth, handleUpload, verifyOfflineKyc);
router.get('/status', protect, authorize('PWD_USER'), getVerificationStatus);
router.get('/photo', protect, authorize('PWD_USER'), getMyPhoto);
router.post('/correction-request', protect, authorize('PWD_USER'), requestCorrection);

// Admin: review, audited correction, revocation
router.get('/users/:userId', protect, authorize('ADMIN'), getUserIdentity);
router.get('/users/:userId/photo', protect, authorize('ADMIN'), getUserPhoto);
router.put('/users/:userId/identity', protect, authorize('ADMIN'), adminCorrectIdentity);
router.post('/users/:userId/correction-request/reject', protect, authorize('ADMIN'), adminRejectCorrection);
router.post('/users/:userId/revoke', protect, authorize('ADMIN'), adminRevokeVerification);

module.exports = router;
