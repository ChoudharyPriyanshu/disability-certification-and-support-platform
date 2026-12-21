const mongoose = require('mongoose');

// Statuses in which an application is "in progress" (excludes DRAFT and the
// terminal APPROVED / REJECTED). An applicant may hold at most one of these.
const IN_PROGRESS_STATUSES = [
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
];

// RPwD Act benchmark disability — most schemes require at least this percentage
const BENCHMARK_DISABILITY_PERCENTAGE = 40;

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
            // B-11: permanent conditions get a lifetime certificate; temporary /
            // progressive ones carry a re-assessment date that becomes validUntil.
            conditionNature: {
                type: String,
                enum: ['PERMANENT', 'TEMPORARY'],
                default: 'PERMANENT',
            },
            reassessmentDate: Date,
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

        // W-10: evaluations superseded by a Medical Authority override are archived here
        evaluationHistory: [
            {
                doctor: { type: mongoose.Schema.Types.ObjectId, ref: 'Doctor' },
                disabilityType: String,
                disabilityPercentage: Number,
                conditionNature: String,
                reassessmentDate: Date,
                notes: String,
                supportingDocuments: [
                    {
                        name: String,
                        url: String,
                        type: { type: String },
                        uploadedAt: Date,
                    },
                ],
                submittedAt: Date,
                assessmentDate: Date,
                assessmentTimeSlot: String,
                archivedAt: { type: Date, default: Date.now },
                archivedReason: String,
            },
        ],

        // W-5: true while the application is in progress. A partial unique index on
        // { applicant } over this flag makes duplicate active applications impossible,
        // even when two submissions race each other.
        isActiveCase: {
            type: Boolean,
            default: false,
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
        // W-6: reject a save() if someone else changed the document since it was loaded
        optimisticConcurrency: true,
    }
);

applicationSchema.index(
    { applicant: 1 },
    { unique: true, partialFilterExpression: { isActiveCase: true }, name: 'one_active_application_per_applicant' }
);

// Add status change to history on save (Mongoose 9 async style — no next())
applicationSchema.pre('save', async function () {
    this.isActiveCase = IN_PROGRESS_STATUSES.includes(this.status);

    if (this.isModified('status')) {
        // Picked up by the post-save hook to notify the applicant (W-18)
        this.$locals.statusChanged = true;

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

// W-18: tell the applicant about every status change. Fire-and-forget so that a
// mail outage never breaks the workflow.
applicationSchema.post('save', function (doc) {
    if (!doc.$locals.statusChanged) return;
    doc.$locals.statusChanged = false;
    // Lazy require avoids a circular import (the service loads models)
    const { notifyApplicationStatusChange } = require('../services/notificationService');
    notifyApplicationStatusChange(doc).catch((err) => {
        console.error(`[Notification] Status email for application ${doc._id} failed:`, err.message);
    });
});

const Application = mongoose.model('Application', applicationSchema);
Application.IN_PROGRESS_STATUSES = IN_PROGRESS_STATUSES;
Application.BENCHMARK_DISABILITY_PERCENTAGE = BENCHMARK_DISABILITY_PERCENTAGE;

module.exports = Application;
