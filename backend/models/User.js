const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const userSchema = new mongoose.Schema(
    {
        name: {
            type: String,
            required: [true, 'Name is required'],
            trim: true,
            minlength: [2, 'Name must be at least 2 characters'],
            maxlength: [100, 'Name cannot exceed 100 characters'],
        },
        email: {
            type: String,
            required: [true, 'Email is required'],
            unique: true,
            lowercase: true,
            trim: true,
            match: [/^\S+@\S+\.\S+$/, 'Please provide a valid email'],
        },
        password: {
            type: String,
            required: [true, 'Password is required'],
            minlength: [8, 'Password must be at least 8 characters'],
            select: false,
        },
        phone: {
            type: String,
            trim: true,
            unique: true,
            sparse: true,
            match: [/^[6-9]\d{9}$/, 'Phone must be 10 digits starting with 6-9'],
        },
        aadhaar: {
            type: String, // AES-256 encrypted
            trim: true,
            select: false, // Never return by default — sensitive data
        },
        // S-8: HMAC of the Aadhaar number — enforces one account per Aadhaar
        aadhaarHash: {
            type: String,
            unique: true,
            sparse: true,
            select: false,
        },
        // Identity verification summary (details live in AadhaarVerification)
        identityVerification: {
            status: {
                type: String,
                enum: ['UNVERIFIED', 'VERIFIED'],
                default: 'UNVERIFIED',
            },
            method: { type: String, default: null }, // e.g. OFFLINE_EKYC_XML
            verifiedAt: { type: Date, default: null },
            verification: { type: mongoose.Schema.Types.ObjectId, ref: 'AadhaarVerification', default: null },
            referenceLast4: { type: String, default: null },
            // Profile fields that came from the verified file and are locked against edits
            verifiedFields: { type: [String], default: [] },
            // True once an admin has corrected a verified field (shown next to the badge)
            adminCorrected: { type: Boolean, default: false },
            // Applicant's request for an admin to correct a locked detail
            correctionRequest: {
                status: { type: String, enum: ['PENDING', 'RESOLVED', 'REJECTED', null], default: null },
                message: { type: String, maxlength: 500, default: null },
                requestedAt: { type: Date, default: null },
                resolvedAt: { type: Date, default: null },
                resolvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin', default: null },
                resolutionNote: { type: String, maxlength: 500, default: null },
            },
            // Audit trail of verification, re-verification, corrections and revocation
            history: [{
                _id: false,
                action: {
                    type: String,
                    enum: ['VERIFIED', 'REVERIFIED', 'ADMIN_CORRECTION', 'REVOKED', 'CORRECTION_REQUESTED', 'CORRECTION_REJECTED'],
                    required: true,
                },
                at: { type: Date, default: Date.now },
                by: { type: mongoose.Schema.Types.ObjectId, default: null },
                byRole: { type: String, enum: ['PWD_USER', 'ADMIN', 'SYSTEM'], default: 'PWD_USER' },
                reason: { type: String, maxlength: 500, default: null },
                changes: [{ _id: false, field: String, from: String, to: String }],
                referenceLast4: { type: String, default: null },
            }],
        },
        // S-9: per-account lockout after repeated failed logins
        failedLoginAttempts: {
            type: Number,
            default: 0,
            select: false,
        },
        lockUntil: {
            type: Date,
            default: null,
            select: false,
        },
        address: {
            type: String,
            trim: true,
            maxlength: [500, 'Address cannot exceed 500 characters'],
        },
        dateOfBirth: {
            type: Date,
        },
        gender: {
            type: String,
            enum: ['Male', 'Female', 'Other', 'Prefer not to say'],
        },
        role: {
            type: String,
            default: 'PWD_USER',
            immutable: true,
        },
    },
    {
        timestamps: true,
    }
);

// Strip empty strings for optional/enum fields before validation (Mongoose 9 async style)
userSchema.pre('validate', async function () {
    if (this.gender === '') this.gender = undefined;
    if (this.dateOfBirth === '') this.dateOfBirth = undefined;
    if (this.phone === '') this.phone = undefined;
    if (this.aadhaar === '') this.aadhaar = undefined;
    if (this.address === '') this.address = undefined;
});

// Hash password before save (Mongoose 9 async style)
userSchema.pre('save', async function () {
    if (!this.isModified('password')) return;
    const salt = await bcrypt.genSalt(12);
    this.password = await bcrypt.hash(this.password, salt);
});
// Compare password
userSchema.methods.matchPassword = async function (enteredPassword) {
    return await bcrypt.compare(enteredPassword, this.password);
};

module.exports = mongoose.model('User', userSchema);
