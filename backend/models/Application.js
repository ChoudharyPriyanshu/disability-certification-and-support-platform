const mongoose = require('mongoose');

const applicationSchema = new mongoose.Schema(
    {
        applicant: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
            required: true,
        },
        // Personal details snapshot
        applicantName: {
            type: String,
            required: true,
        },
        dateOfBirth: Date,
        gender: String,
        address: String,
        phone: String,

        // Disability information
        disabilityType: {
            type: String,
            required: [true, 'Disability type is required'],
            enum: [
                'Locomotor',
                'Visual',
                'Hearing',
                'Speech & Language',
                'Intellectual',
                'Mental Illness',
                'Multiple Disabilities',
                'Other',
            ],
        },
        disabilityDescription: {
            type: String,
            required: [true, 'Disability description is required'],
        },
        congenitalOrAcquired: {
            type: String,
            enum: ['Congenital', 'Acquired'],
        },

        // Documents
        documents: [
            {
                name: { type: String, required: true },
                url: { type: String, required: true },
                type: {
                    type: String,
                    enum: ['medical_report', 'id_proof', 'photo', 'address_proof', 'other'],
                },
                status: {
                    type: String,
                    enum: ['PENDING', 'APPROVED', 'REJECTED'],
                    default: 'PENDING',
                },
                doctorRemarks: String,
                uploadedAt: { type: Date, default: Date.now },
            },
        ],

        // Workflow status
        status: {
            type: String,
            enum: [
                'DRAFT',
                'SUBMITTED',
                'UNDER_REVIEW',
                'DOCTOR_ASSIGNED',
                'ASSESSMENT_SCHEDULED',
                'ASSESSMENT_COMPLETED',
                'EVALUATION_SUBMITTED',
                'DOCTOR_APPROVED',
                'DOCUMENTS_REQUESTED',
                'DOCTOR_REJECTED',
                'SECONDARY_REVIEW',
                'APPROVED',
                'REJECTED',
            ],
            default: 'SUBMITTED',
        },
        previousStatus: String,
        documentsApprovedByDoctor: {
            type: Boolean,
            default: false,
        },

        // Document Revisions History
        revisionCount: {
            type: Number,
            default: 0,
        },
        documentRevisions: [
            {
                revisionNumber: { type: Number, required: true },
                requestedBy: {
                    type: mongoose.Schema.Types.ObjectId,
                    ref: 'Doctor',
                },
                doctorRemarks: { type: String, default: '' },
                requestedAt: { type: Date, default: Date.now },
                resubmittedAt: Date,
                documentsSnapshot: [
                    {
                        name: { type: String },
                        url: { type: String },
                        type: { type: String },
                        uploadedAt: { type: Date },
                    },
                ],
            },
        ],

        // Secondary Review & Medical Authority Override
        isSecondaryReview: {
            type: Boolean,
            default: false,
        },
        isOverrideApplied: {
            type: Boolean,
            default: false,
        },
        overrideCount: {
            type: Number,
            default: 0,
        },
        doctorRejectionRemarks: String,
        previousDoctors: [
            {
                doctor: {
                    type: mongoose.Schema.Types.ObjectId,
                    ref: 'Doctor',
                },
                rejectedAt: { type: Date, default: Date.now },
                remarks: String,
            },
        ],

        // Doctor assignment
        assignedDoctor: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Doctor',
        },
        assessmentDate: Date,
        assessmentTimeSlot: String, // display label only, e.g. "10:00 AM - 11:00 AM"
        // Absolute UTC instants of the slot window — the source of truth for timing checks
        assessmentStartAt: Date,
        assessmentEndAt: Date,
        rescheduleRequest: {
            requested: { type: Boolean, default: false },
            requestedAt: Date,
            requestedBy: {
                type: mongoose.Schema.Types.ObjectId,
            },
            requestedByRole: {
                type: String,
                enum: ['PWD_USER', 'DOCTOR'],
            },
            reason: String,
        },

        // Doctor evaluation
        doctorEvaluation: {
            disabilityType: String,
            disabilityPercentage: {
                type: Number,
                min: 0,
                max: 100,
            },
            notes: String,
            supportingDocuments: [
                {
                    name: String,
                    url: String,
                    type: {
                        type: String,
                        enum: ['photograph', 'report', 'other'],
                    },
                    uploadedAt: { type: Date, default: Date.now },
                },
            ],
            submittedAt: Date,
        },

        // DB-level lock preventing concurrent certificate generation for this
        // application (works across restarts and multiple server instances)
        certificateGenerationLockedAt: {
            type: Date,
            default: null,
        },

        // Admin actions
        adminRemarks: String,
        reviewedBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Admin',
        },

        // Status history for timeline tracking
        statusHistory: [
            {
                status: { type: String, required: true },
                changedBy: {
                    type: mongoose.Schema.Types.ObjectId,
                    refPath: 'statusHistory.changedByModel',
                },
                changedByRole: {
                    type: String,
                    enum: ['PWD_USER', 'DOCTOR', 'ADMIN', 'SYSTEM'],
                },
                changedByModel: {
                    type: String,
                    enum: ['User', 'Doctor', 'Admin'],
                },
                remarks: { type: String, default: '' },
                timestamp: { type: Date, default: Date.now },
                changedAt: { type: Date, default: Date.now },
            },
        ],
    },
    {
        timestamps: true,
    }
);

// Add status change to history on save (Mongoose 9 async style — no next())
applicationSchema.pre('save', async function () {
    if (this.isModified('status')) {
        let changedByModel = 'User';
        if (this._statusChangedByRole === 'ADMIN') changedByModel = 'Admin';
        else if (this._statusChangedByRole === 'DOCTOR') changedByModel = 'Doctor';
        else if (this._statusChangedByRole === 'PWD_USER') changedByModel = 'User';

        this.statusHistory.push({
            status: this.status,
            changedBy: this._statusChangedBy || null,
            changedByRole: this._statusChangedByRole || 'PWD_USER',
            changedByModel: changedByModel,
            remarks: this._statusRemarks || '',
            timestamp: new Date(),
            changedAt: new Date(),
        });
    }
});

module.exports = mongoose.model('Application', applicationSchema);
