const express = require('express');
const rateLimit = require('express-rate-limit');
const router = express.Router();
const {
    registerUser,
    registerAdmin,
    registerDoctor,
    loginUser,
    getProfile,
    updateProfile,
    getDoctors,
    deactivateDoctor,
    activateDoctor,
    changePassword,
} = require('../controllers/authController');
const { protect, authorize } = require('../middleware/auth');
const {
    registrationValidationRules,
    adminRegistrationValidationRules,
    doctorRegistrationValidationRules,
    loginValidationRules,
    changePasswordValidationRules,
    handleValidationErrors,
} = require('../middleware/validateRegistration');

// Rate limiter for registration — max 5 attempts per IP per 15 minutes
const registerLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 5,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
        success: false,
        message: 'Too many registration attempts. Please try again after 15 minutes.',
    },
});

// Rate limiter for login — max 10 attempts per IP per 15 minutes (S-9).
// Per-account lockout (5 failures → 15 min) is enforced in loginUser.
const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 10,
    skipSuccessfulRequests: true,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
        success: false,
        message: 'Too many login attempts. Please try again after 15 minutes.',
    },
});

// Public routes
router.post('/register', registerLimiter, registrationValidationRules, handleValidationErrors, registerUser);
router.post('/login', loginLimiter, loginValidationRules, handleValidationErrors, loginUser);

// Protected routes
// Admin (Medical Authority) accounts can only be created by an existing admin.
// The very first admin is bootstrapped from the CLI: `npm run create-admin`.
router.post('/admin/register', protect, authorize('ADMIN'), registerLimiter, adminRegistrationValidationRules, handleValidationErrors, registerAdmin);
router.get('/profile', protect, getProfile);
router.put('/profile', protect, updateProfile);
router.put('/change-password', protect, changePasswordValidationRules, handleValidationErrors, changePassword);
router.post('/doctor/register', protect, authorize('ADMIN'), doctorRegistrationValidationRules, handleValidationErrors, registerDoctor);
router.get('/doctors', protect, authorize('ADMIN'), getDoctors);
// Doctors are never hard-deleted (W-1): DELETE is kept as an alias for deactivation
router.put('/doctors/:id/deactivate', protect, authorize('ADMIN'), deactivateDoctor);
router.put('/doctors/:id/activate', protect, authorize('ADMIN'), activateDoctor);
router.delete('/doctors/:id', protect, authorize('ADMIN'), deactivateDoctor);

module.exports = router;
