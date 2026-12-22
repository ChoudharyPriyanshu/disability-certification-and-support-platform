const express = require('express');
const rateLimit = require('express-rate-limit');
const router = express.Router();
const { protect, authorize, optionalAuth } = require('../middleware/auth');
const {
    handleUpload,
    verifyOfflineKyc,
    getVerificationStatus,
    getAvailability,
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

router.get('/offline-ekyc/availability', getAvailability);
router.post('/offline-ekyc/verify', verifyLimiter, optionalAuth, handleUpload, verifyOfflineKyc);
router.get('/status', protect, authorize('PWD_USER'), getVerificationStatus);

module.exports = router;
