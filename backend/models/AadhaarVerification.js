const mongoose = require('mongoose');

/**
 * Record of an Aadhaar Paperless Offline e-KYC verification attempt.
 *
 * Data minimisation: this collection NEVER holds the Aadhaar number, the Share Code,
 * the raw XML, or the mobile/email hashes from the XML. It keeps only what is needed to
 * prove that identity was verified, by which method, when, with what consent, and against
 * which UIDAI certificate — plus the resident's photograph, encrypted, for the record the
 * account currently uses (older records have it removed when the user re-verifies).
 */
const aadhaarVerificationSchema = new mongoose.Schema(
    {
        // Set when the verification is attached to an account (at registration or later)
        user: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
            default: null,
            index: true,
        },
        method: {
            type: String,
            enum: ['OFFLINE_EKYC_XML'],
            default: 'OFFLINE_EKYC_XML',
        },
        status: {
            type: String,
            enum: ['VERIFIED', 'FAILED'],
            required: true,
        },
        // Machine-readable failure code (no personal data), e.g. INVALID_SIGNATURE
        failureCode: {
            type: String,
            default: null,
        },
        // UIDAI referenceId: last 4 digits of Aadhaar + generation timestamp.
        // Last-4 is the masked form UIDAI permits to be displayed/stored.
        referenceId: {
            type: String,
            default: null,
        },
        xmlGeneratedAt: {
            type: Date,
            default: null,
        },
        // Minimum identity details, only for VERIFIED records
        verifiedName: { type: String, default: null },
        verifiedDob: { type: Date, default: null },
        // Some offline XMLs carry only the year of birth
        verifiedYearOfBirth: { type: Number, default: null },
        verifiedGender: {
            type: String,
            enum: ['Male', 'Female', 'Other', null],
            default: null,
        },
        verifiedState: { type: String, default: null },
        verifiedPincode: { type: String, default: null },
        // Whether the mobile number given by the user matches the hash in the XML.
        // null = not checked (no number given, or the XML has no mobile hash).
        mobileMatched: {
            type: Boolean,
            default: null,
        },
        // Photograph from the signed XML: AES-256-GCM encrypted base64 JPEG (utils/encryption).
        // Never returned by default; served only through the authenticated photo endpoints.
        photo: { type: String, default: null, select: false },
        signatureAlgorithm: { type: String, default: null },
        // SHA-256 fingerprint of the trusted UIDAI certificate that verified the signature
        certificateFingerprint: { type: String, default: null },
        consent: {
            given: { type: Boolean, required: true },
            textVersion: { type: String, required: true },
            givenAt: { type: Date, required: true },
        },
        // Pre-registration verifications are single-use and expire
        consumedAt: { type: Date, default: null },
        expiresAt: { type: Date, default: null },
    },
    { timestamps: true }
);

// Unlinked pre-registration records are deleted automatically once expired
aadhaarVerificationSchema.index(
    { expiresAt: 1 },
    { expireAfterSeconds: 0, partialFilterExpression: { user: null } }
);

module.exports = mongoose.model('AadhaarVerification', aadhaarVerificationSchema);
