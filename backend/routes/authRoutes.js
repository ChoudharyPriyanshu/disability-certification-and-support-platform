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
    deleteDoctor,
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

// Rate limiter for login — max 10 attempts per IP per 15 minutes
const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 100,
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
router.post('/admin/register', registerLimiter, adminRegistrationValidationRules, handleValidationErrors, registerAdmin);

// Protected routes
router.get('/profile', protect, getProfile);
router.put('/profile', protect, updateProfile);
router.put('/change-password', protect, changePasswordValidationRules, handleValidationErrors, changePassword);
router.post('/doctor/register', protect, authorize('ADMIN'), doctorRegistrationValidationRules, handleValidationErrors, registerDoctor);
router.get('/doctors', protect, authorize('ADMIN'), getDoctors);
router.delete('/doctors/:id', protect, authorize('ADMIN'), deleteDoctor);

module.exports = router;
