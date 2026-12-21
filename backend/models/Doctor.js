const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const doctorSchema = new mongoose.Schema(
    {
        name: {
            type: String,
            required: [true, 'Name is required'],
            trim: true,
            maxlength: 100,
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
            minlength: 6,
            select: false,
        },
        specialization: {
            type: String,
            required: [true, 'Specialization is required'],
            trim: true,
        },
        licenseNumber: {
            type: String, // AES-256 encrypted
            required: [true, 'License number is required'],
        },
        hospital: {
            type: String,
            required: [true, 'Hospital name is required'],
            trim: true,
        },
        assignedCases: [
            {
                type: mongoose.Schema.Types.ObjectId,
                ref: 'Application',
            },
        ],
        role: {
            type: String,
            default: 'DOCTOR',
            immutable: true,
        },
        mustChangePassword: {
            type: Boolean,
            default: true,
        },
        isActive: {
            type: Boolean,
            default: true,
        },
        // S-9: per-account lockout after repeated failed logins
        failedLoginAttempts: { type: Number, default: 0, select: false },
        lockUntil: { type: Date, default: null, select: false },
    },
    {
        timestamps: true,
    }
);

// Hash password before save (Mongoose 9 async style — no next())
doctorSchema.pre('save', async function () {
    if (!this.isModified('password')) return;
    const salt = await bcrypt.genSalt(12);
    this.password = await bcrypt.hash(this.password, salt);
});

// Compare password
doctorSchema.methods.matchPassword = async function (enteredPassword) {
    return await bcrypt.compare(enteredPassword, this.password);
};

module.exports = mongoose.model('Doctor', doctorSchema);
