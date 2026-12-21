const Application = require('../models/Application');
const { getAssessmentWindow, clearAssessmentSchedule } = require('../utils/assessmentWindow');

// W-8: the statuses each doctor decision may be taken from
const DECISION_SOURCE_STATUSES = {
    APPROVE: ['DOCTOR_ASSIGNED', 'SECONDARY_REVIEW'],
    REQUEST_DOCUMENTS: ['DOCTOR_ASSIGNED', 'SECONDARY_REVIEW', 'ASSESSMENT_SCHEDULED'],
    FINAL_REJECT: ['DOCTOR_ASSIGNED', 'SECONDARY_REVIEW', 'ASSESSMENT_SCHEDULED'],
};

// B-11: furthest re-assessment date a doctor may set for a temporary condition
const MAX_REASSESSMENT_YEARS = 5;

/**
 * @desc    Get doctor's assigned cases
 * @route   GET /api/doctor/cases
 * @access  Private (Doctor)
 */
const getAssignedCases = async (req, res, next) => {
    try {
        const cases = await Application.find({ assignedDoctor: req.user._id })
            .populate('applicant', 'name email phone dateOfBirth gender address')
            .sort({ createdAt: -1 });

        res.json({
            success: true,
            count: cases.length,
            data: cases,
        });
    } catch (error) {
        next(error);
    }
};

/**
 * @desc    Get single assigned case detail
 * @route   GET /api/doctor/cases/:id
 * @access  Private (Doctor)
 */
const getCaseDetail = async (req, res, next) => {
    try {
        const application = await Application.findById(req.params.id)
            .populate('applicant', 'name email phone dateOfBirth gender address');

        if (!application) {
            return res.status(404).json({
                success: false,
                message: 'Case not found',
            });
        }

        // Ensure doctor is assigned to this case
        if (!application.assignedDoctor || application.assignedDoctor.toString() !== req.user._id.toString()) {
            return res.status(403).json({
                success: false,
                message: 'Not authorized to view this case',
            });
        }

        res.json({
            success: true,
            data: application,
        });
    } catch (error) {
        next(error);
    }
};

/**
 * @desc    Submit evaluation for a case
 * @route   PUT /api/doctor/cases/:id/evaluate
 * @access  Private (Doctor)
 */
const submitEvaluation = async (req, res, next) => {
    try {
        const { disabilityType, disabilityPercentage, notes, conditionNature, reassessmentDate } = req.body;

        const application = await Application.findById(req.params.id);

        if (!application) {
            return res.status(404).json({
                success: false,
                message: 'Case not found',
            });
        }

        // Ensure doctor is assigned to this case
        if (!application.assignedDoctor || application.assignedDoctor.toString() !== req.user._id.toString()) {
            return res.status(403).json({
                success: false,
                message: 'Not authorized to evaluate this case',
            });
        }

        // W-9: require the right status AND approved documents AND a schedule. A stale
        // assessmentDate from an earlier round must not unlock evaluation on its own.
        if (!['ASSESSMENT_SCHEDULED', 'EVALUATION_SUBMITTED'].includes(application.status)
            || !application.documentsApprovedByDoctor
            || !application.assessmentDate) {
            return res.status(400).json({
                success: false,
                message: `Cannot submit evaluation — the documents must be approved and the physical assessment scheduled by the Medical Authority first (Current status: ${application.status})`,
            });
        }

        // Check if scheduled physical assessment date/time is currently active (not future and not past end time)
        {
            const { startTs, endTs } = getAssessmentWindow(application);
            const formattedDate = new Date(application.assessmentDate).toLocaleDateString('en-IN');
            const timeSlot = application.assessmentTimeSlot || new Date(application.assessmentDate).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
            const now = Date.now();

            if (startTs && startTs > now) {
                return res.status(400).json({
                    success: false,
                    message: `Cannot submit evaluation before the scheduled physical assessment time (${formattedDate} at ${timeSlot})`,
                });
            }
            if (endTs && endTs < now) {
                return res.status(400).json({
                    success: false,
                    message: `Cannot submit evaluation — the scheduled physical assessment window (${formattedDate} at ${timeSlot}) has passed`,
                });
            }
        }

        // W-7: 0% is a legitimate finding — validate presence and range, not truthiness.
        // Whole numbers only: the on-chain registry stores the percentage as uint8.
        const percentage = disabilityPercentage === '' || disabilityPercentage == null ? NaN : Number(disabilityPercentage);
        if (!Number.isInteger(percentage) || percentage < 0 || percentage > 100) {
            return res.status(400).json({
                success: false,
                message: 'Disability percentage must be a whole number between 0 and 100',
            });
        }

        // B-11: permanent vs temporary condition
        const nature = conditionNature === 'TEMPORARY' ? 'TEMPORARY' : 'PERMANENT';
        let reassessAt;
        if (nature === 'TEMPORARY') {
            reassessAt = reassessmentDate ? new Date(reassessmentDate) : null;
            const maxDate = new Date();
            maxDate.setFullYear(maxDate.getFullYear() + MAX_REASSESSMENT_YEARS);
            if (!reassessAt || isNaN(reassessAt.getTime()) || reassessAt <= new Date() || reassessAt > maxDate) {
                return res.status(400).json({
                    success: false,
                    message: `For a temporary condition, set a re-assessment date in the future (at most ${MAX_REASSESSMENT_YEARS} years ahead)`,
                });
            }
        }

        // Handle supporting documents if any
        const supportingDocuments = [];
        if (req.files && req.files.length > 0) {
            req.files.forEach((file) => {
                // Determine type based on mimetype or other logic
                let type = 'other';
                if (file.mimetype.startsWith('image/')) {
                    type = 'photograph';
                } else if (file.mimetype === 'application/pdf') {
                    type = 'report';
                }

                supportingDocuments.push({
                    name: file.originalname,
                    url: `/uploads/${req.user._id}/${file.filename}`, // Assuming this is how URLs are constructed
                    type,
                    uploadedAt: new Date(),
                });
            });
        }

        application.doctorEvaluation = {
            disabilityType: disabilityType || application.disabilityType,
            disabilityPercentage: percentage,
            notes,
            conditionNature: nature,
            reassessmentDate: reassessAt,
            supportingDocuments,
            submittedAt: new Date(),
        };

        application.status = 'EVALUATION_SUBMITTED';
        application._statusChangedBy = req.user._id;
        application._statusChangedByRole = 'DOCTOR';
        application._statusRemarks = `Doctor evaluation submitted: ${percentage}% ${disabilityType || application.disabilityType} (${nature === 'TEMPORARY' ? `temporary, re-assess by ${reassessAt.toLocaleDateString('en-IN')}` : 'permanent'})`;
        await application.save();

        res.json({
            success: true,
            message: 'Evaluation submitted successfully',
            data: application,
        });
    } catch (error) {
        next(error);
    }
};

/**
 * @desc    Verify applicant document
 * @route   PUT /api/doctor/cases/:id/documents/:docId/verify
 * @access  Private (Doctor)
 */
const verifyDocument = async (req, res, next) => {
    try {
        const { status, remarks } = req.body;
        const { id, docId } = req.params;

        if (!['APPROVED', 'REJECTED'].includes(status)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid status. Must be APPROVED or REJECTED',
            });
        }

        const application = await Application.findById(id);

        if (!application) {
            return res.status(404).json({
                success: false,
                message: 'Case not found',
            });
        }

        // Ensure doctor is assigned to this case
        if (!application.assignedDoctor || application.assignedDoctor.toString() !== req.user._id.toString()) {
            return res.status(403).json({
                success: false,
                message: 'Not authorized for this case',
            });
        }

        const doc = application.documents.id(docId);
        if (!doc) {
            return res.status(404).json({
                success: false,
                message: 'Document not found',
            });
        }

        doc.status = status;
        doc.doctorRemarks = remarks || '';
        await application.save();

        res.json({
            success: true,
            message: `Document ${status.toLowerCase()} successfully`,
            data: application,
        });
    } catch (error) {
        next(error);
    }
};

/**
 * @desc    Submit doctor decision (Approve, Request More Documents, Final Reject)
 * @route   POST /api/doctor/cases/:id/decision
 * @access  Private (Doctor)
 */
const submitDoctorDecision = async (req, res, next) => {
    try {
        const { decision, remarks } = req.body;
        const { id } = req.params;

        if (!['APPROVE', 'REQUEST_DOCUMENTS', 'FINAL_REJECT'].includes(decision)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid decision type. Must be APPROVE, REQUEST_DOCUMENTS, or FINAL_REJECT',
            });
        }

        const application = await Application.findById(id);
        if (!application) {
            return res.status(404).json({
                success: false,
                message: 'Case not found',
            });
        }

        // Row-level authorization check — ensure assigned doctor matches
        if (!application.assignedDoctor || application.assignedDoctor.toString() !== req.user._id.toString()) {
            return res.status(403).json({
                success: false,
                message: 'Not authorized for this case',
            });
        }

        // Prevent decisions on terminal or closed states
        if (['APPROVED', 'REJECTED'].includes(application.status)) {
            return res.status(400).json({
                success: false,
                message: `Cannot submit decision — application is already ${application.status.toLowerCase()}`,
            });
        }

        // W-8: e.g. no rejecting or requesting documents after the evaluation is in,
        // and no second rejection while already DOCTOR_REJECTED
        if (!DECISION_SOURCE_STATUSES[decision].includes(application.status)) {
            return res.status(400).json({
                success: false,
                message: `This decision is not allowed in the current status (${application.status.replace(/_/g, ' ')})`,
            });
        }

        if (decision === 'REQUEST_DOCUMENTS') {
            if (!remarks || !remarks.trim()) {
                return res.status(400).json({
                    success: false,
                    message: 'Remarks are mandatory when requesting additional documents',
                });
            }

            const newRevNum = (application.revisionCount || 0) + 1;
            const currentDocsSnapshot = (application.documents || []).map((d) => ({
                name: d.name,
                url: d.url,
                type: d.type,
                uploadedAt: d.uploadedAt || new Date(),
            }));

            if (!application.documentRevisions) application.documentRevisions = [];
            application.documentRevisions.push({
                revisionNumber: newRevNum,
                requestedBy: req.user._id,
                doctorRemarks: remarks.trim(),
                requestedAt: new Date(),
                documentsSnapshot: currentDocsSnapshot,
            });

            application.previousStatus = application.status;
            application.revisionCount = newRevNum;
            application.documentsApprovedByDoctor = false;
            // Any existing slot is void: the case must be re-approved and re-scheduled
            clearAssessmentSchedule(application);
            application.status = 'DOCUMENTS_REQUESTED';
            application._statusChangedBy = req.user._id;
            application._statusChangedByRole = 'DOCTOR';
            application._statusRemarks = `Doctor requested additional documents: ${remarks.trim()}`;
            await application.save();

            return res.json({
                success: true,
                message: 'Document request sent to applicant successfully',
                data: application,
            });
        }

        if (decision === 'FINAL_REJECT') {
            if (!remarks || !remarks.trim()) {
                return res.status(400).json({
                    success: false,
                    message: 'Remarks are mandatory when rejecting an application',
                });
            }

            application.status = 'DOCTOR_REJECTED';
            application.doctorRejectionRemarks = remarks.trim();

            if (!application.previousDoctors) application.previousDoctors = [];
            application.previousDoctors.push({
                doctor: req.user._id,
                rejectedAt: new Date(),
                remarks: remarks.trim(),
            });

            application._statusChangedBy = req.user._id;
            application._statusChangedByRole = 'DOCTOR';
            application._statusRemarks = `Doctor Final Reject: ${remarks.trim()}`;
            await application.save();

            return res.json({
                success: true,
                message: 'Application marked as Doctor Rejected and escalated to Medical Authority',
                data: application,
            });
        }

        if (decision === 'APPROVE') {
            application.documentsApprovedByDoctor = true;
            application._statusChangedBy = req.user._id;
            application._statusChangedByRole = 'DOCTOR';
            application._statusRemarks = remarks?.trim() || 'Doctor approved resubmitted documents and case review';
            await application.save();

            return res.json({
                success: true,
                message: 'Case review & documents approved by doctor. Application is ready for assessment scheduling.',
                data: application,
            });
        }
    } catch (error) {
        next(error);
    }
};

/**
 * @desc    Request Medical Authority to reschedule a past-due assessment
 * @route   POST /api/doctor/cases/:id/request-reschedule
 * @access  Private (Doctor)
 */
const requestReschedule = async (req, res, next) => {
    try {
        const { reason } = req.body;
        const application = await Application.findById(req.params.id);

        if (!application) {
            return res.status(404).json({
                success: false,
                message: 'Case not found',
            });
        }

        if (!application.assignedDoctor || application.assignedDoctor.toString() !== req.user._id.toString()) {
            return res.status(403).json({
                success: false,
                message: 'Not authorized for this case',
            });
        }

        if (application.status !== 'ASSESSMENT_SCHEDULED' || !application.assessmentDate) {
            return res.status(400).json({
                success: false,
                message: 'Reschedule can only be requested for a scheduled assessment',
            });
        }

        const targetTimestamp = getAssessmentWindow(application).startTs;
        if (!targetTimestamp || targetTimestamp > Date.now()) {
            return res.status(400).json({
                success: false,
                message: 'Reschedule can only be requested after the scheduled assessment date and time has passed',
            });
        }

        const trimmedReason = (reason || '').trim();
        if (!trimmedReason) {
            return res.status(400).json({
                success: false,
                message: 'Please provide a reason for requesting a reschedule',
            });
        }

        application.rescheduleRequest = {
            requested: true,
            requestedAt: new Date(),
            requestedBy: req.user._id,
            requestedByRole: 'DOCTOR',
            reason: trimmedReason,
        };
        application.statusHistory.push({
            status: application.status,
            changedBy: req.user._id,
            changedByRole: 'DOCTOR',
            changedByModel: 'Doctor',
            remarks: `Doctor requested assessment reschedule: ${trimmedReason}`,
            timestamp: new Date(),
            changedAt: new Date(),
        });

        await application.save();

        res.json({
            success: true,
            message: 'Reschedule request sent to Medical Authority',
            data: application,
        });
    } catch (error) {
        next(error);
    }
};

module.exports = {
    getAssignedCases,
    getCaseDetail,
    submitEvaluation,
    verifyDocument,
    submitDoctorDecision,
    requestReschedule,
};
