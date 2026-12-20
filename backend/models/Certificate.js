const mongoose = require('mongoose');

const certificateSchema = new mongoose.Schema(
    {
        application: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Application',
            required: true,
        },
        user: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
            required: true,
        },
        certificateNumber: {
            type: String,
            unique: true,
            required: true,
        },
        disabilityType: {
            type: String,
            required: true,
        },
        disabilityPercentage: {
            type: Number,
            required: true,
            min: 0,
            max: 100,
        },
        issuedBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Admin',
            required: true,
        },
        issuedDate: {
            type: Date,
            default: Date.now,
        },
        validUntil: {
            type: Date,
        },
        qrCodeData: {
            type: String,
        },
        pdfUrl: {
            type: String,
        },
        certificateHash: {
            type: String,
            unique: true,
        },
        verificationHash: {
            type: String,
            unique: true,
            sparse: true,
        },
        status: {
            type: String,
            enum: ['active', 'revoked'],
            default: 'active',
        },
        blockchainTxHash: {
            type: String,
            default: null,
        },
        transactionHash: {
            type: String,
            default: null,
        },
        contractAddress: {
            type: String,
            default: null,
        },
        blockchainStatus: {
            type: String,
            enum: ['NONE', 'PENDING', 'CONFIRMED', 'FAILED', 'REVOKED'],
            default: 'NONE',
        },
        blockchainNetwork: {
            type: String,
            default: null,
        },
        blockchainBlockNumber: {
            type: Number,
            default: null,
        },
        certificateVersion: {
            type: Number,
            default: 1,
        },
        isVerified: {
            type: Boolean,
            default: false,
        },
        // Pending-first issuance: the record is written with blockchainStatus PENDING
        // before the transaction is sent, so a failure at any later step is resumable.
        blockchainError: {
            type: String,
            default: null,
        },
        lastAttemptAt: {
            type: Date,
            default: null,
        },
        // Non-PII parameters sent on-chain, kept so a retry re-sends identical data
        onChainMeta: {
            authorityId: String,
            doctorId: String,
            hospitalId: String,
        },
        revocationTxHash: {
            type: String,
            default: null,
        },
        revokedAt: {
            type: Date,
            default: null,
        },
    },
    {
        timestamps: true,
    }
);

module.exports = mongoose.model('Certificate', certificateSchema);
