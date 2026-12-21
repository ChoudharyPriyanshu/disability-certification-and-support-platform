const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const adminSchema = new mongoose.Schema(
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
        institution: {
            type: String,
            required: [true, 'Institution is required'],
            trim: true,
            minlength: [3, 'Institution must be at least 3 characters'],
            maxlength: [200, 'Institution cannot exceed 200 characters'],
        },
        designation: {
            type: String,
            required: [true, 'Designation is required'],
            trim: true,
            minlength: [2, 'Designation must be at least 2 characters'],
            maxlength: [100, 'Designation cannot exceed 100 characters'],
        },
        role: {
            type: String,
            default: 'ADMIN',
            immutable: true,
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
adminSchema.pre('save', async function () {
    if (!this.isModified('password')) return;
    const salt = await bcrypt.genSalt(12);
    this.password = await bcrypt.hash(this.password, salt);
});

// Compare password
adminSchema.methods.matchPassword = async function (enteredPassword) {
    return await bcrypt.compare(enteredPassword, this.password);
};

module.exports = mongoose.model('Admin', adminSchema);
