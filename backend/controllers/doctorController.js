const Application = require('../models/Application');

const getAssessmentRange = (dateVal, slotVal) => {
    if (!dateVal) return { startTs: null, endTs: null };
    const d = new Date(dateVal);
    if (isNaN(d.getTime())) return { startTs: null, endTs: null };

    const parseTimeOnDate = (timeStr) => {
        const timeMatch = timeStr.match(/(\d{1,2}):(\d{2})\s*(AM|PM)?/i);
        if (!timeMatch) return null;
        let hour = parseInt(timeMatch[1], 10);
        const min = parseInt(timeMatch[2], 10);
        const period = timeMatch[3]?.toUpperCase();

        if (period === 'PM' && hour < 12) hour += 12;
        if (period === 'AM' && hour === 12) hour = 0;

        const localDate = new Date(d);
        localDate.setHours(hour, min, 0, 0);
        return localDate.getTime();
    };

    if (slotVal && typeof slotVal === 'string') {
        const matches = slotVal.match(/\d{1,2}:\d{2}\s*(?:AM|PM)?/gi);
        if (matches && matches.length >= 2) {
            return {
                startTs: parseTimeOnDate(matches[0]),
                endTs: parseTimeOnDate(matches[1]),
            };
        }
        if (matches && matches.length === 1) {
            const startTs = parseTimeOnDate(matches[0]);
            return { startTs, endTs: startTs ? startTs + 60 * 60 * 1000 : null };
        }
    }
    const startTs = d.getTime();
    return { startTs, endTs: startTs + 60 * 60 * 1000 };
};

const getAssessmentTimestamp = (dateVal, slotVal) => getAssessmentRange(dateVal, slotVal).startTs;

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
        const { disabilityType, disabilityPercentage, notes } = req.body;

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

        if (!['ASSESSMENT_SCHEDULED', 'EVALUATION_SUBMITTED', 'ASSESSMENT_COMPLETED', 'DOCTOR_APPROVED'].includes(application.status) && !application.assessmentDate) {
            return res.status(400).json({
                success: false,
                message: `Cannot submit evaluation — physical assessment must be scheduled first by the Medical Authority (Current status: ${application.status})`,
            });
        }

        // Check if scheduled physical assessment date/time is currently active (not future and not past end time)
        if (application.assessmentDate) {
            const { startTs, endTs } = getAssessmentRange(application.assessmentDate, application.assessmentTimeSlot);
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

        if (!disabilityPercentage || disabilityPercentage < 0 || disabilityPercentage > 100) {
            return res.status(400).json({
                success: false,
                message: 'Disability percentage must be between 0 and 100',
            });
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
            disabilityPercentage,
            notes,
            supportingDocuments,
            submittedAt: new Date(),
        };

        application.status = 'EVALUATION_SUBMITTED';
        application._statusChangedBy = req.user._id;
        application._statusChangedByRole = 'DOCTOR';
        application._statusRemarks = `Doctor evaluation submitted: ${disabilityPercentage}% ${disabilityType || application.disabilityType}`;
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

        const targetTimestamp = getAssessmentTimestamp(application.assessmentDate, application.assessmentTimeSlot);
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
