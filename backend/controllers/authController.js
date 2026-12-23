const crypto = require('crypto');
const mongoose = require('mongoose');
const User = require('../models/User');
const Admin = require('../models/Admin');
const Doctor = require('../models/Doctor');
const Application = require('../models/Application');
const generateToken = require('../utils/generateToken');
const { encrypt, hashIdentifier } = require('../utils/encryption');

// S-9: lock an account for LOCK_MINUTES after MAX_FAILED_LOGINS consecutive failures
const MAX_FAILED_LOGINS = 5;
const LOCK_MINUTES = 15;
const { sanitize } = require('../middleware/validateRegistration');
const { sendDoctorOnboardingEmail } = require('../services/emailService');
const {
    claimRegistrationVerification,
    releaseRegistrationVerification,
    linkVerificationToUser,
} = require('./aadhaarController');
const { verifiedFieldsFrom, lockedFields, sameValue } = require('../utils/identityFields');

const generateTempPassword = () => {
    const chars = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!@#$%^&*';
    let pwd = 'Doc#';
    const randomBytes = crypto.randomBytes(6);
    for (let i = 0; i < randomBytes.length; i++) {
        pwd += chars[randomBytes[i] % chars.length];
    }
    pwd += '9A!z';
    return pwd;
};

/**
 * @desc    Register PwD user
 * @route   POST /api/auth/register
 * @access  Public
 */
const registerUser = async (req, res, next) => {
    try {
        const { name, email, password, phone, aadhaar, address, aadhaarVerificationToken } = req.body;
        let { dateOfBirth, gender } = req.body;

        // Sanitize inputs (defense-in-depth beyond express-validator)
        let cleanName = sanitize(name?.replace(/\s+/g, ' ').trim());
        const cleanEmail = sanitize(email?.trim().toLowerCase());
        const cleanPhone = sanitize(phone?.trim());
        let cleanAddress = sanitize(address?.trim());

        // Check if email already exists
        const existingEmail = await User.findOne({ email: cleanEmail });
        if (existingEmail) {
            return res.status(409).json({
                success: false,
                message: 'An account with this email already exists',
                errors: [{ field: 'email', message: 'This email is already registered' }],
            });
        }

        // Check if phone already exists
        if (cleanPhone) {
            const existingPhone = await User.findOne({ phone: cleanPhone });
            if (existingPhone) {
                return res.status(409).json({
                    success: false,
                    message: 'An account with this phone number already exists',
                    errors: [{ field: 'phone', message: 'This phone number is already registered' }],
                });
            }
        }

        // Aadhaar Offline e-KYC (optional): the verified identity overrides what was typed
        let ekyc = null;
        if (aadhaarVerificationToken) {
            try {
                ekyc = await claimRegistrationVerification(aadhaarVerificationToken);
            } catch (err) {
                return res.status(err.httpStatus || 400).json({
                    success: false,
                    code: err.code,
                    message: err.message,
                    errors: [{ field: 'aadhaarVerification', message: err.message }],
                });
            }
            const id = ekyc.identity;
            if (!aadhaar || aadhaar.trim().slice(-4) !== id.last4) {
                await releaseRegistrationVerification(ekyc.verification._id);
                return res.status(400).json({
                    success: false,
                    message: 'The Aadhaar number entered does not match your verified e-KYC file.',
                    errors: [{ field: 'aadhaar', message: `Must end in ${id.last4}, as in your verified e-KYC file` }],
                });
            }
            if (!id.dateOfBirth && id.yearOfBirth && new Date(dateOfBirth).getFullYear() !== id.yearOfBirth) {
                await releaseRegistrationVerification(ekyc.verification._id);
                return res.status(400).json({
                    success: false,
                    message: `Date of birth must be in ${id.yearOfBirth}, as in your verified e-KYC file.`,
                    errors: [{ field: 'dateOfBirth', message: `Year of birth must be ${id.yearOfBirth}` }],
                });
            }
            cleanName = sanitize(id.name);
            if (id.dateOfBirth) dateOfBirth = id.dateOfBirth;
            if (id.gender) gender = id.gender;
            if (id.address && id.address.length >= 10) cleanAddress = sanitize(id.address);
        }

        // S-8: one account per Aadhaar, checked via a keyed hash (the ciphertext is
        // randomised, so it can't be compared)
        const aadhaarHash = aadhaar ? hashIdentifier(aadhaar) : undefined;
        if (aadhaarHash && await User.exists({ aadhaarHash })) {
            if (ekyc) await releaseRegistrationVerification(ekyc.verification._id);
            return res.status(409).json({
                success: false,
                message: 'An account with this Aadhaar number already exists',
                errors: [{ field: 'aadhaar', message: 'This Aadhaar number is already registered' }],
            });
        }

        // Encrypt Aadhaar — never store raw. On the e-KYC path the number is not stored at all
        // (identity is proven by the verified file); only the keyed hash is kept, for duplicates.
        const encryptedAadhaar = aadhaar && !ekyc ? encrypt(aadhaar.trim()) : undefined;

        let user;
        const userId = new mongoose.Types.ObjectId();
        try {
            user = await User.create({
                _id: userId,
                name: cleanName,
                email: cleanEmail,
                password, // Hashed by pre-save hook — never log raw
                phone: cleanPhone,
                aadhaar: encryptedAadhaar,
                aadhaarHash,
                address: cleanAddress,
                dateOfBirth,
                gender,
                ...(ekyc && {
                    identityVerification: {
                        status: 'VERIFIED',
                        method: 'OFFLINE_EKYC_XML',
                        verifiedAt: ekyc.verification.createdAt,
                        verification: ekyc.verification._id,
                        referenceLast4: ekyc.identity.last4,
                        verifiedFields: verifiedFieldsFrom(ekyc.identity),
                        history: [{ action: 'VERIFIED', by: userId, byRole: 'PWD_USER', referenceLast4: ekyc.identity.last4 }],
                    },
                }),
            });
        } catch (createErr) {
            if (ekyc) await releaseRegistrationVerification(ekyc.verification._id);
            throw createErr;
        }
        if (ekyc) await linkVerificationToUser(ekyc.verification._id, user._id);

        const token = generateToken(user._id, 'PWD_USER');

        // Response — never expose password or aadhaar
        res.status(201).json({
            success: true,
            data: {
                _id: user._id,
                name: user.name,
                email: user.email,
                phone: user.phone,
                address: user.address,
                dateOfBirth: user.dateOfBirth,
                gender: user.gender,
                role: 'PWD_USER',
                identityVerification: {
                    status: user.identityVerification?.status || 'UNVERIFIED',
                    lockedFields: lockedFields(user),
                },
                token,
            },
        });
    } catch (error) {
        next(error);
    }
};

/**
 * @desc    Register a new admin / Medical Authority account
 * @route   POST /api/auth/admin/register
 * @access  Private (Admin) — public self-registration is not allowed.
 *          The first admin is created with `npm run create-admin`.
 */
const registerAdmin = async (req, res, next) => {
    try {
        const { name, email, password, institution, designation } = req.body;

        // Sanitize inputs (defense-in-depth beyond express-validator)
        const cleanName = sanitize(name?.replace(/\s+/g, ' ').trim());
        const cleanEmail = sanitize(email?.trim().toLowerCase());
        const cleanInstitution = sanitize(institution?.replace(/\s+/g, ' ').trim());
        const cleanDesignation = sanitize(designation?.replace(/\s+/g, ' ').trim());

        // Check if email already exists
        const existingAdmin = await Admin.findOne({ email: cleanEmail });
        if (existingAdmin) {
            return res.status(409).json({
                success: false,
                message: 'An admin account with this email already exists',
                errors: [{ field: 'email', message: 'This email is already registered' }],
            });
        }

        const admin = await Admin.create({
            name: cleanName,
            email: cleanEmail,
            password, // Hashed by pre-save hook — never log raw
            institution: cleanInstitution,
            designation: cleanDesignation,
        });

        console.log(`[Auth] Admin account ${admin.email} created by admin ${req.user.email} (${req.user._id})`);

        // Response — never expose password. No token is issued: the account is
        // created on behalf of someone else, who must sign in with their own credentials.
        res.status(201).json({
            success: true,
            message: `Medical Authority account created for ${admin.email}.`,
            data: {
                _id: admin._id,
                name: admin.name,
                email: admin.email,
                role: 'ADMIN',
                institution: admin.institution,
                designation: admin.designation,
            },
        });
    } catch (error) {
        next(error);
    }
};

/**
 * @desc    Register doctor (admin-only) with secure temporary password & onboarding email
 * @route   POST /api/auth/doctor/register
 * @access  Private (Admin)
 */
const registerDoctor = async (req, res, next) => {
    try {
        const { name, email, specialization, licenseNumber, hospital } = req.body;

        const cleanName = sanitize(name?.replace(/\s+/g, ' ').trim());
        const cleanEmail = sanitize(email?.trim().toLowerCase());
        const cleanSpecialization = sanitize(specialization?.trim());
        const cleanLicense = sanitize(licenseNumber?.trim());
        const cleanHospital = sanitize(hospital?.trim());

        const existingDoctor = await Doctor.findOne({ email: cleanEmail });
        if (existingDoctor) {
            return res.status(409).json({
                success: false,
                message: 'A doctor account with this email already exists',
                errors: [{ field: 'email', message: 'This email is already registered' }],
            });
        }

        // Generate secure temporary password
        const tempPassword = generateTempPassword();

        // Encrypt license number
        const encryptedLicense = cleanLicense ? encrypt(cleanLicense) : undefined;

        // Create Doctor record with mustChangePassword = true
        const doctor = await Doctor.create({
            name: cleanName,
            email: cleanEmail,
            password: tempPassword,
            specialization: cleanSpecialization,
            licenseNumber: encryptedLicense,
            hospital: cleanHospital,
            mustChangePassword: true,
            isActive: true,
        });

        // Email delivery — rollback if email dispatch fails to prevent inconsistent state
        const loginUrl = `${process.env.FRONTEND_URL || 'http://localhost:5173'}/login`;
        try {
            await sendDoctorOnboardingEmail({
                email: cleanEmail,
                name: cleanName,
                tempPassword,
                loginUrl,
            });
        } catch (emailErr) {
            await Doctor.findByIdAndDelete(doctor._id);
            return res.status(500).json({
                success: false,
                message: 'Failed to send doctor onboarding email. Doctor account was not created.',
            });
        }

        // Secure response — never expose password in JSON response
        res.status(201).json({
            success: true,
            message: `Doctor Dr. ${doctor.name} registered successfully. Login credentials sent to ${doctor.email}.`,
            data: {
                _id: doctor._id,
                name: doctor.name,
                email: doctor.email,
                role: 'DOCTOR',
                specialization: doctor.specialization,
                hospital: doctor.hospital,
                mustChangePassword: doctor.mustChangePassword,
            },
        });
    } catch (error) {
        next(error);
    }
};

/**
 * @desc    Login (all roles)
 * @route   POST /api/auth/login
 * @access  Public
 */
const loginUser = async (req, res, next) => {
    try {
        const { email, password, role } = req.body;

        if (!email || !password) {
            return res.status(400).json({
                success: false,
                message: 'Please provide email and password',
            });
        }

        let user;
        let userRole;
        let Model;

        // Look up user in the appropriate collection
        switch (role) {
            case 'ADMIN':
                Model = Admin;
                userRole = 'ADMIN';
                break;
            case 'DOCTOR':
                Model = Doctor;
                userRole = 'DOCTOR';
                break;
            default:
                Model = User;
                userRole = 'PWD_USER';
        }
        user = await Model.findOne({ email }).select('+password +failedLoginAttempts +lockUntil');

        if (!user) {
            return res.status(401).json({
                success: false,
                message: 'Invalid email or password',
            });
        }

        if (user.isActive === false) {
            return res.status(401).json({
                success: false,
                message: 'Your account is inactive. Please contact system administrator.',
            });
        }

        if (user.lockUntil && user.lockUntil > new Date()) {
            const minutes = Math.ceil((user.lockUntil - Date.now()) / 60000);
            return res.status(423).json({
                success: false,
                message: `Too many failed login attempts. This account is locked — try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`,
            });
        }

        const isMatch = await user.matchPassword(password);
        if (!isMatch) {
            // updateOne: atomic and skips the password-hashing save hook
            const attempts = (user.lockUntil && user.lockUntil <= new Date() ? 0 : (user.failedLoginAttempts || 0)) + 1;
            const update = attempts >= MAX_FAILED_LOGINS
                ? { failedLoginAttempts: 0, lockUntil: new Date(Date.now() + LOCK_MINUTES * 60 * 1000) }
                : { failedLoginAttempts: attempts, lockUntil: null };
            await Model.updateOne({ _id: user._id }, { $set: update });

            if (update.lockUntil) {
                return res.status(423).json({
                    success: false,
                    message: `Too many failed login attempts. This account is locked for ${LOCK_MINUTES} minutes.`,
                });
            }
            return res.status(401).json({
                success: false,
                message: 'Invalid email or password',
            });
        }

        if (user.failedLoginAttempts || user.lockUntil) {
            await Model.updateOne({ _id: user._id }, { $set: { failedLoginAttempts: 0, lockUntil: null } });
        }

        const token = generateToken(user._id, userRole);

        res.json({
            success: true,
            data: {
                _id: user._id,
                name: user.name,
                email: user.email,
                role: userRole,
                phone: user.phone,
                address: user.address,
                dateOfBirth: user.dateOfBirth,
                gender: user.gender,
                mustChangePassword: !!user.mustChangePassword,
                ...(userRole === 'PWD_USER' && {
                    identityVerification: {
                        status: user.identityVerification?.status || 'UNVERIFIED',
                        lockedFields: lockedFields(user),
                    },
                }),
                ...(userRole === 'ADMIN' && {
                    institution: user.institution,
                    designation: user.designation,
                }),
                ...(userRole === 'DOCTOR' && {
                    specialization: user.specialization,
                    hospital: user.hospital,
                }),
                token,
            },
        });
    } catch (error) {
        next(error);
    }
};

/**
 * @desc    Get current user profile
 * @route   GET /api/auth/profile
 * @access  Private
 */
const getProfile = async (req, res, next) => {
    try {
        res.json({
            success: true,
            data: req.user,
        });
    } catch (error) {
        next(error);
    }
};

/**
 * @desc    Update user profile
 * @route   PUT /api/auth/profile
 * @access  Private
 */
const updateProfile = async (req, res, next) => {
    try {
        const { name, phone, address, dateOfBirth, gender } = req.body;
        const updateData = {};
        const fail = (field, message) => res.status(400).json({ success: false, message, errors: [{ field, message }] });

        // S-10: same rules and XSS sanitiser as registration
        if (name !== undefined && name !== '') {
            const cleanName = sanitize(String(name).replace(/\s+/g, ' ').trim());
            if (cleanName.length < 2 || cleanName.length > 100 || !/^[a-zA-Z\s'.,-]+$/.test(cleanName)) {
                return fail('name', 'Name must be 2–100 letters (spaces, apostrophes, dots, commas and hyphens allowed)');
            }
            updateData.name = cleanName;
        }
        if (phone !== undefined && phone !== '') {
            const cleanPhone = String(phone).trim();
            if (!/^[6-9]\d{9}$/.test(cleanPhone)) return fail('phone', 'Phone must be exactly 10 digits starting with 6-9');
            updateData.phone = cleanPhone;
        }
        if (address !== undefined && address !== '') {
            const cleanAddress = sanitize(String(address).trim());
            if (cleanAddress.length < 10 || cleanAddress.length > 500) return fail('address', 'Address must be between 10 and 500 characters');
            updateData.address = cleanAddress;
        }
        if (dateOfBirth) {
            const dob = new Date(dateOfBirth);
            if (isNaN(dob.getTime()) || dob > new Date()) return fail('dateOfBirth', 'Invalid date of birth');
            updateData.dateOfBirth = dob;
        }
        if (gender) {
            if (!['Male', 'Female', 'Other', 'Prefer not to say'].includes(gender)) return fail('gender', 'Invalid gender selection');
            updateData.gender = gender;
        }

        let Model;
        switch (req.user.role) {
            case 'ADMIN':
                Model = Admin;
                break;
            case 'DOCTOR':
                Model = Doctor;
                break;
            default:
                Model = User;
        }

        // Identity fields verified through Aadhaar e-KYC cannot be edited by hand: they change
        // only by re-verifying or through an audited admin correction (see aadhaarController)
        if (req.user.role === 'PWD_USER') {
            const changed = lockedFields(req.user).find((field) =>
                updateData[field] !== undefined && !sameValue(field, updateData[field], req.user[field]));
            if (changed) {
                return res.status(403).json({
                    success: false,
                    code: 'IDENTITY_LOCKED',
                    message: 'This detail was verified through Aadhaar e-KYC and cannot be changed here. Re-verify with a fresh UIDAI file, or request a correction.',
                    errors: [{ field: changed, message: 'Verified through Aadhaar e-KYC' }],
                });
            }
            // Unchanged locked values are simply not written
            lockedFields(req.user).forEach((field) => { delete updateData[field]; });
        }

        const updatedUser = await Model.findByIdAndUpdate(
            req.user._id,
            updateData,
            { returnDocument: 'after', runValidators: true }
        );

        res.json({
            success: true,
            data: updatedUser,
        });
    } catch (error) {
        next(error);
    }
};

/**
 * @desc    List all doctors (admin only)
 * @route   GET /api/auth/doctors
 * @access  Private (Admin)
 */
// Statuses in which a case still needs action from its assigned doctor
const DOCTOR_PENDING_STATUSES = ['DOCTOR_ASSIGNED', 'DOCUMENTS_REQUESTED', 'SECONDARY_REVIEW', 'ASSESSMENT_SCHEDULED'];

const getDoctors = async (req, res, next) => {
    try {
        const doctors = await Doctor.find().select('-password').sort({ createdAt: -1 }).lean();

        // Number of open cases per doctor, so admins can see who still has work pending
        const counts = await Application.aggregate([
            { $match: { assignedDoctor: { $in: doctors.map((d) => d._id) }, status: { $in: DOCTOR_PENDING_STATUSES } } },
            { $group: { _id: '$assignedDoctor', count: { $sum: 1 } } },
        ]);
        const countMap = new Map(counts.map((c) => [c._id.toString(), c.count]));

        res.json({
            success: true,
            data: doctors.map((d) => ({ ...d, activeCaseCount: countMap.get(d._id.toString()) || 0 })),
        });
    } catch (error) {
        next(error);
    }
};

/**
 * @desc    Deactivate a doctor (soft delete). The record is kept so history,
 *          certificates and audit trails still resolve the doctor's name.
 *          Refused while the doctor has open cases — reassign them first.
 * @route   PUT /api/auth/doctors/:id/deactivate   (DELETE /api/auth/doctors/:id is an alias)
 * @access  Private (Admin)
 */
const deactivateDoctor = async (req, res, next) => {
    try {
        const doctor = await Doctor.findById(req.params.id);
        if (!doctor) {
            return res.status(404).json({ success: false, message: 'Doctor not found' });
        }
        if (doctor.isActive === false) {
            return res.status(400).json({ success: false, message: `Dr. ${doctor.name} is already deactivated` });
        }

        const openCases = await Application.find({
            assignedDoctor: doctor._id,
            status: { $in: DOCTOR_PENDING_STATUSES },
        }).select('_id status');

        if (openCases.length > 0) {
            return res.status(409).json({
                success: false,
                message: `Dr. ${doctor.name} has ${openCases.length} open case(s). Reassign them to another doctor before deactivating.`,
                openCases: openCases.map((a) => ({
                    id: a._id,
                    ref: a._id.toString().slice(-8).toUpperCase(),
                    status: a.status,
                })),
            });
        }

        doctor.isActive = false;
        await doctor.save();
        console.log(`[Auth] Doctor ${doctor.email} deactivated by admin ${req.user.email}`);
        res.json({ success: true, message: `Dr. ${doctor.name} deactivated. They can no longer sign in or receive cases.` });
    } catch (error) {
        next(error);
    }
};

/**
 * @desc    Reactivate a previously deactivated doctor
 * @route   PUT /api/auth/doctors/:id/activate
 * @access  Private (Admin)
 */
const activateDoctor = async (req, res, next) => {
    try {
        const doctor = await Doctor.findById(req.params.id);
        if (!doctor) {
            return res.status(404).json({ success: false, message: 'Doctor not found' });
        }
        doctor.isActive = true;
        await doctor.save();
        console.log(`[Auth] Doctor ${doctor.email} reactivated by admin ${req.user.email}`);
        res.json({ success: true, message: `Dr. ${doctor.name} reactivated` });
    } catch (error) {
        next(error);
    }
};

/**
 * @desc    Change password (authenticated users / temporary password transition)
 * @route   PUT /api/auth/change-password
 * @access  Private
 */
const changePassword = async (req, res, next) => {
    try {
        const { currentPassword, newPassword, confirmPassword } = req.body;

        if (!currentPassword || !newPassword || !confirmPassword) {
            return res.status(400).json({
                success: false,
                message: 'Please provide current password, new password, and confirm password',
            });
        }

        if (newPassword !== confirmPassword) {
            return res.status(400).json({
                success: false,
                message: 'New password and confirm password do not match',
            });
        }

        let Model;
        switch (req.user.role) {
            case 'ADMIN':
                Model = Admin;
                break;
            case 'DOCTOR':
                Model = Doctor;
                break;
            default:
                Model = User;
        }

        const user = await Model.findById(req.user._id).select('+password');
        if (!user) {
            return res.status(404).json({
                success: false,
                message: 'User account not found',
            });
        }

        // Verify current password
        const isMatch = await user.matchPassword(currentPassword);
        if (!isMatch) {
            return res.status(400).json({
                success: false,
                message: 'Current password is incorrect',
            });
        }

        // Prevent reusing temporary or current password
        if (currentPassword === newPassword) {
            return res.status(400).json({
                success: false,
                message: 'New password cannot be the same as your current/temporary password',
            });
        }

        // Update password and clear mustChangePassword flag
        user.password = newPassword;
        user.mustChangePassword = false;
        await user.save();

        const freshToken = generateToken(user._id, req.user.role);

        res.json({
            success: true,
            message: 'Password changed successfully',
            data: {
                _id: user._id,
                name: user.name,
                email: user.email,
                role: req.user.role,
                mustChangePassword: false,
                token: freshToken,
            },
        });
    } catch (error) {
        next(error);
    }
};

module.exports = {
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
};
