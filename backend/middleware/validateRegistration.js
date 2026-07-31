const { body, validationResult } = require('express-validator');
const xss = require('xss');

// ─── Verhoeff Checksum Tables ──────────────────────────────────
const verhoeffD = [
    [0,1,2,3,4,5,6,7,8,9],
    [1,2,3,4,0,6,7,8,9,5],
    [2,3,4,0,1,7,8,9,5,6],
    [3,4,0,1,2,8,9,5,6,7],
    [4,0,1,2,3,9,5,6,7,8],
    [5,9,8,7,6,0,4,3,2,1],
    [6,5,9,8,7,1,0,4,3,2],
    [7,6,5,9,8,2,1,0,4,3],
    [8,7,6,5,9,3,2,1,0,4],
    [9,8,7,6,5,4,3,2,1,0],
];

const verhoeffP = [
    [0,1,2,3,4,5,6,7,8,9],
    [1,5,7,6,2,8,3,0,9,4],
    [5,8,0,3,7,9,6,1,4,2],
    [8,9,1,6,0,4,3,5,2,7],
    [9,4,5,3,1,2,6,8,7,0],
    [4,2,8,6,5,7,3,9,0,1],
    [2,7,9,3,8,0,6,4,1,5],
    [7,0,4,6,9,1,3,2,5,8],
];

const verhoeffInv = [0,4,3,2,1,5,6,7,8,9];

/**
 * Validate Aadhaar number using Verhoeff checksum algorithm
 */
const isValidAadhaarChecksum = (aadhaar) => {
    if (!/^\d{12}$/.test(aadhaar)) return false;
    let c = 0;
    const digits = aadhaar.split('').map(Number).reverse();
    for (let i = 0; i < digits.length; i++) {
        c = verhoeffD[c][verhoeffP[i % 8][digits[i]]];
    }
    return c === 0;
};

/**
 * Sanitize a string value — strip XSS and HTML injection
 */
const sanitize = (value) => {
    if (typeof value !== 'string') return value;
    return xss(value, {
        whiteList: {},
        stripIgnoreTag: true,
        stripIgnoreTagBody: ['script', 'style'],
    });
};

// ─── Validation Rules ──────────────────────────────────────────
const registrationValidationRules = [
    // Full Name
    body('name')
        .trim()
        .notEmpty().withMessage('Full name is required')
        .isLength({ min: 2, max: 100 }).withMessage('Name must be between 2 and 100 characters')
        .matches(/^[a-zA-Z\s'.,-]+$/).withMessage('Name contains invalid characters')
        .custom((value) => {
            if (/^\d+$/.test(value.trim())) {
                throw new Error('Name cannot be numeric only');
            }
            return true;
        })
        .customSanitizer((value) => {
            // Normalize multiple spaces to single space
            return sanitize(value.replace(/\s+/g, ' ').trim());
        }),

    // Email
    body('email')
        .trim()
        .notEmpty().withMessage('Email is required')
        .isEmail().withMessage('Please provide a valid email address')
        .normalizeEmail({ gmail_remove_dots: false })
        .custom((value) => {
            // Reject consecutive dots in local part
            const localPart = value.split('@')[0];
            if (/\.\./.test(localPart)) {
                throw new Error('Email contains invalid consecutive dots');
            }
            return true;
        })
        .customSanitizer((value) => sanitize(value.toLowerCase())),

    // Password
    body('password')
        .notEmpty().withMessage('Password is required')
        .isLength({ min: 8 }).withMessage('Password must be at least 8 characters')
        .custom((value) => {
            if (/^\s+$/.test(value)) {
                throw new Error('Password cannot be whitespace only');
            }
            if (!/[A-Z]/.test(value)) {
                throw new Error('Password must contain at least one uppercase letter');
            }
            if (!/[a-z]/.test(value)) {
                throw new Error('Password must contain at least one lowercase letter');
            }
            if (!/\d/.test(value)) {
                throw new Error('Password must contain at least one number');
            }
            if (!/[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?`~]/.test(value)) {
                throw new Error('Password must contain at least one special character');
            }
            return true;
        }),

    // Phone
    body('phone')
        .trim()
        .notEmpty().withMessage('Phone number is required')
        .matches(/^[6-9]\d{9}$/).withMessage('Phone must be exactly 10 digits starting with 6-9'),

    // Aadhaar
    body('aadhaar')
        .trim()
        .notEmpty().withMessage('Aadhaar number is required')
        .matches(/^\d{12}$/).withMessage('Aadhaar must be exactly 12 digits')
        .custom((value) => {
            if (!isValidAadhaarChecksum(value)) {
                throw new Error('Invalid Aadhaar number (checksum failed)');
            }
            return true;
        }),

    // Date of Birth
    body('dateOfBirth')
        .notEmpty().withMessage('Date of birth is required')
        .isISO8601({ strict: true }).withMessage('Invalid date format')
        .custom((value) => {
            const dob = new Date(value);
            const today = new Date();
            today.setHours(0, 0, 0, 0);
            if (isNaN(dob.getTime())) {
                throw new Error('Invalid date');
            }
            if (dob > today) {
                throw new Error('Date of birth cannot be in the future');
            }
            return true;
        }),

    // Gender
    body('gender')
        .trim()
        .notEmpty().withMessage('Gender is required')
        .isIn(['Male', 'Female', 'Other', 'Prefer not to say']).withMessage('Invalid gender selection'),

    // Address
    body('address')
        .trim()
        .notEmpty().withMessage('Address is required')
        .isLength({ min: 10, max: 500 }).withMessage('Address must be between 10 and 500 characters')
        .customSanitizer((value) => sanitize(value)),
];

// ─── Admin Registration Validation Rules ───────────────────────
const adminRegistrationValidationRules = [
    // Full Name (same rules as PwD)
    body('name')
        .trim()
        .notEmpty().withMessage('Full name is required')
        .isLength({ min: 2, max: 100 }).withMessage('Name must be between 2 and 100 characters')
        .matches(/^[a-zA-Z\s'.,-]+$/).withMessage('Name contains invalid characters')
        .custom((value) => {
            if (/^\d+$/.test(value.trim())) {
                throw new Error('Name cannot be numeric only');
            }
            return true;
        })
        .customSanitizer((value) => sanitize(value.replace(/\s+/g, ' ').trim())),

    // Email (same rules as PwD)
    body('email')
        .trim()
        .notEmpty().withMessage('Email is required')
        .isEmail().withMessage('Please provide a valid email address')
        .normalizeEmail({ gmail_remove_dots: false })
        .custom((value) => {
            const localPart = value.split('@')[0];
            if (/\.\./.test(localPart)) {
                throw new Error('Email contains invalid consecutive dots');
            }
            return true;
        })
        .customSanitizer((value) => sanitize(value.toLowerCase())),

    // Password (same rules as PwD)
    body('password')
        .notEmpty().withMessage('Password is required')
        .isLength({ min: 8 }).withMessage('Password must be at least 8 characters')
        .custom((value) => {
            if (/^\s+$/.test(value)) {
                throw new Error('Password cannot be whitespace only');
            }
            if (!/[A-Z]/.test(value)) {
                throw new Error('Password must contain at least one uppercase letter');
            }
            if (!/[a-z]/.test(value)) {
                throw new Error('Password must contain at least one lowercase letter');
            }
            if (!/\d/.test(value)) {
                throw new Error('Password must contain at least one number');
            }
            if (!/[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?`~]/.test(value)) {
                throw new Error('Password must contain at least one special character');
            }
            return true;
        }),

    // Institution
    body('institution')
        .trim()
        .notEmpty().withMessage('Institution is required')
        .isLength({ min: 3, max: 200 }).withMessage('Institution must be between 3 and 200 characters')
        .customSanitizer((value) => sanitize(value.replace(/\s+/g, ' ').trim())),

    // Designation
    body('designation')
        .trim()
        .notEmpty().withMessage('Designation is required')
        .isLength({ min: 2, max: 100 }).withMessage('Designation must be between 2 and 100 characters')
        .customSanitizer((value) => sanitize(value.replace(/\s+/g, ' ').trim())),
];

// ─── Login Validation Rules ────────────────────────────────────
const loginValidationRules = [
    body('email')
        .trim()
        .notEmpty().withMessage('Email is required')
        .isEmail().withMessage('Please provide a valid email address')
        .normalizeEmail({ gmail_remove_dots: false })
        .customSanitizer((value) => sanitize(value.toLowerCase())),

    body('password')
        .notEmpty().withMessage('Password is required')
        .isLength({ min: 6 }).withMessage('Password must be at least 6 characters'),

    body('role')
        .optional()
        .trim()
        .isIn(['PWD_USER', 'DOCTOR', 'ADMIN']).withMessage('Invalid role specified'),
];

// ─── Doctor Registration Validation Rules (Admin Onboarding) ───
const doctorRegistrationValidationRules = [
    body('name')
        .trim()
        .notEmpty().withMessage('Full name is required')
        .isLength({ min: 2, max: 100 }).withMessage('Name must be between 2 and 100 characters')
        .customSanitizer((value) => sanitize(value.replace(/\s+/g, ' ').trim())),

    body('email')
        .trim()
        .notEmpty().withMessage('Email is required')
        .isEmail().withMessage('Please provide a valid email address')
        .normalizeEmail({ gmail_remove_dots: false })
        .customSanitizer((value) => sanitize(value.toLowerCase())),

    body('specialization')
        .trim()
        .notEmpty().withMessage('Specialization is required')
        .customSanitizer((value) => sanitize(value.trim())),

    body('licenseNumber')
        .trim()
        .notEmpty().withMessage('Medical License Number is required')
        .customSanitizer((value) => sanitize(value.trim())),

    body('hospital')
        .trim()
        .notEmpty().withMessage('Hospital/Institute name is required')
        .customSanitizer((value) => sanitize(value.trim())),
];

// ─── Change Password Validation Rules ──────────────────────────
const changePasswordValidationRules = [
    body('currentPassword')
        .notEmpty().withMessage('Current password is required'),

    body('newPassword')
        .notEmpty().withMessage('New password is required')
        .isLength({ min: 8 }).withMessage('Password must be at least 8 characters')
        .custom((value) => {
            if (/^\s+$/.test(value)) {
                throw new Error('Password cannot be whitespace only');
            }
            if (!/[A-Z]/.test(value)) {
                throw new Error('Password must contain at least one uppercase letter');
            }
            if (!/[a-z]/.test(value)) {
                throw new Error('Password must contain at least one lowercase letter');
            }
            if (!/\d/.test(value)) {
                throw new Error('Password must contain at least one number');
            }
            if (!/[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?`~]/.test(value)) {
                throw new Error('Password must contain at least one special character');
            }
            return true;
        }),

    body('confirmPassword')
        .notEmpty().withMessage('Please confirm your new password')
        .custom((value, { req }) => {
            if (value !== req.body.newPassword) {
                throw new Error('Confirm password does not match new password');
            }
            return true;
        }),
];

// ─── Validation Result Handler ─────────────────────────────────
const handleValidationErrors = (req, res, next) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
        const formattedErrors = errors.array().map((err) => ({
            field: err.path,
            message: err.msg,
        }));

        // Deduplicate — keep first error per field
        const seen = new Set();
        const uniqueErrors = formattedErrors.filter((e) => {
            if (seen.has(e.field)) return false;
            seen.add(e.field);
            return true;
        });

        return res.status(400).json({
            success: false,
            message: 'Validation failed',
            errors: uniqueErrors,
        });
    }
    next();
};

module.exports = {
    registrationValidationRules,
    adminRegistrationValidationRules,
    doctorRegistrationValidationRules,
    loginValidationRules,
    changePasswordValidationRules,
    handleValidationErrors,
    isValidAadhaarChecksum,
    sanitize,
};
