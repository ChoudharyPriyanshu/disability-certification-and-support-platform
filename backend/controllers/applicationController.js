const Application = require('../models/Application');
const Certificate = require('../models/Certificate');
const Doctor = require('../models/Doctor');
const { DEFAULT_SLOT_MS, getAssessmentWindow, clearAssessmentSchedule } = require('../utils/assessmentWindow');
const { applyVerifiedIdentity } = require('../utils/identityFields');

const MAX_SLOT_MS = 8 * 60 * 60 * 1000;

// Statuses in which the case is waiting on its assigned doctor (or on the
// applicant for that doctor). A doctor can be swapped out in any of these.
const REASSIGNABLE_STATUSES = [
    'DOCTOR_ASSIGNED',
    'DOCUMENTS_REQUESTED',
    'SECONDARY_REVIEW',
    'ASSESSMENT_SCHEDULED',
];

const { IN_PROGRESS_STATUSES } = Application;

// Statuses from which the Medical Authority may reject outright (W-11). Mirrors the
// admin UI: before a doctor is involved, or once the doctor's evaluation is in.
// Doctor-rejected cases go through accept-rejection / override instead.
const ADMIN_REJECTABLE_STATUSES = ['SUBMITTED', 'UNDER_REVIEW', 'EVALUATION_SUBMITTED', 'DOCTOR_APPROVED', 'ASSESSMENT_COMPLETED'];

const refOf = (application) => application._id.toString().slice(-8).toUpperCase();

/**
 * W-4: why this applicant may not start a new application, or null if they may.
 *  - another application is already in progress, or
 *  - an approved application still stands (certificate active or not yet issued).
 * A new application is allowed again only once the earlier certificate is revoked.
 */
const getApplyBlocker = async (applicantId, excludeId) => {
    const query = { applicant: applicantId, status: { $in: IN_PROGRESS_STATUSES } };
    if (excludeId) query._id = { $ne: excludeId };
    const inProgress = await Application.findOne(query).select('status');
    if (inProgress) {
        return `You already have an active application in progress (Ref: ${refOf(inProgress)}, Status: ${inProgress.status.replace(/_/g, ' ')}).`;
    }

    const approved = await Application.find({ applicant: applicantId, status: 'APPROVED' }).select('_id');
    for (const app of approved) {
        const latestCert = await Certificate.findOne({ application: app._id }).sort({ createdAt: -1 }).select('status certificateNumber');
        if (!latestCert) {
            return `Your application (Ref: ${refOf(app)}) has been approved and its certificate is being issued. A new application is not needed.`;
        }
        if (latestCert.status !== 'revoked') {
            return `You already hold a disability certificate (${latestCert.certificateNumber}). A new application can only be made if that certificate is revoked.`;
        }
    }
    return null;
};

/** W-5: the unique partial index on { applicant, isActiveCase } fired — a racing submit won */
const isDuplicateActiveError = (err) => err?.code === 11000
    && (Boolean(err.keyPattern?.applicant) || /one_active_application/.test(err.message || ''));

const DUPLICATE_ACTIVE_MESSAGE = 'Cannot submit duplicate active application — you already have an active application in progress.';

/**
 * @desc    Submit new application
 * @route   POST /api/applications
 * @access  Private (PwD User)
 */
const submitApplication = async (req, res, next) => {
    try {
        const {
            draftId,
            disabilityType,
            disabilityDescription,
            congenitalOrAcquired,
            applicantName,
            dateOfBirth,
            gender,
            address,
            phone,
        } = req.body;

        // W-4: no second application while one is in progress or a certificate stands
        const blocker = await getApplyBlocker(req.user._id, draftId);
        if (blocker) {
            return res.status(400).json({
                success: false,
                message: `Cannot submit application — ${blocker}`,
            });
        }

        // Validate Date of Birth on application submission
        const targetDob = dateOfBirth || req.user.dateOfBirth;
        if (targetDob) {
            const dob = new Date(targetDob);
            if (isNaN(dob.getTime())) {
                return res.status(400).json({
                    success: false,
                    message: 'Invalid date of birth format',
                });
            }
            if (dob > new Date()) {
                return res.status(400).json({
                    success: false,
                    message: 'Date of birth cannot be in the future',
                });
            }
        }

        let application;

        // If converting from draft
        if (draftId) {
            application = await Application.findOne({ _id: draftId, applicant: req.user._id, status: 'DRAFT' });
        }

        if (!application) {
            // Find existing draft if any
            application = await Application.findOne({ applicant: req.user._id, status: 'DRAFT' });
        }

        if (application) {
            application.applicantName = applicantName || req.user.name;
            application.dateOfBirth = dateOfBirth || req.user.dateOfBirth;
            application.gender = gender || req.user.gender;
            application.address = address || req.user.address;
            application.phone = phone || req.user.phone;
            application.disabilityType = disabilityType || application.disabilityType;
            application.disabilityDescription = disabilityDescription || application.disabilityDescription;
            application.congenitalOrAcquired = congenitalOrAcquired || application.congenitalOrAcquired;
            application.status = 'SUBMITTED';
        } else {
            application = new Application({
                applicant: req.user._id,
                applicantName: applicantName || req.user.name,
                dateOfBirth: dateOfBirth || req.user.dateOfBirth,
                gender: gender || req.user.gender,
                address: address || req.user.address,
                phone: phone || req.user.phone,
                disabilityType,
                disabilityDescription,
                congenitalOrAcquired,
                status: 'SUBMITTED',
            });
        }

        // W-14: the pre-save hook writes the single SUBMITTED history entry
        application._statusChangedBy = req.user._id;
        application._statusChangedByRole = 'PWD_USER';
        application._statusRemarks = 'Application submitted';

        // Aadhaar-verified identity cannot be overridden through the request body
        applyVerifiedIdentity(application, req.user);

        // Handle document uploads if files were attached
        if (req.files && req.files.length > 0) {
            const newDocs = req.files.map((file) => ({
                name: file.originalname,
                url: `/uploads/${req.user._id}/${file.filename}`,
                type: req.body.documentType || 'other',
            }));
            application.documents.push(...newDocs);
        }

        await application.save();

        res.status(201).json({
            success: true,
            data: application,
        });
    } catch (error) {
        if (isDuplicateActiveError(error)) {
            return res.status(400).json({ success: false, message: DUPLICATE_ACTIVE_MESSAGE });
        }
        next(error);
    }
};

/**
 * @desc    Save or update draft application
 * @route   POST /api/applications/draft
 * @access  Private (PwD User)
 */
const saveDraft = async (req, res, next) => {
    try {
        const {
            draftId,
            disabilityType,
            disabilityDescription,
            congenitalOrAcquired,
            applicantName,
            dateOfBirth,
            gender,
            address,
            phone,
        } = req.body;

        const blocker = await getApplyBlocker(req.user._id);
        if (blocker) {
            return res.status(400).json({
                success: false,
                message: `Cannot create draft — ${blocker}`,
            });
        }

        let application;

        if (draftId) {
            application = await Application.findOne({ _id: draftId, applicant: req.user._id, status: 'DRAFT' });
        }

        if (!application) {
            application = await Application.findOne({ applicant: req.user._id, status: 'DRAFT' });
        }

        if (application) {
            if (disabilityType) application.disabilityType = disabilityType;
            if (disabilityDescription) application.disabilityDescription = disabilityDescription;
            if (congenitalOrAcquired) application.congenitalOrAcquired = congenitalOrAcquired;
            if (applicantName) application.applicantName = applicantName;
            if (dateOfBirth) application.dateOfBirth = dateOfBirth;
            if (gender) application.gender = gender;
            if (address) application.address = address;
            if (phone) application.phone = phone;
        } else {
            application = new Application({
                applicant: req.user._id,
                applicantName: applicantName || req.user.name,
                dateOfBirth: dateOfBirth || req.user.dateOfBirth,
                gender: gender || req.user.gender,
                address: address || req.user.address,
                phone: phone || req.user.phone,
                disabilityType: disabilityType || 'Other',
                disabilityDescription: disabilityDescription || 'Draft application',
                congenitalOrAcquired,
                status: 'DRAFT',
            });
        }

        applyVerifiedIdentity(application, req.user);

        if (req.files && req.files.length > 0) {
            const newDocs = req.files.map((file) => ({
                name: file.originalname,
                url: `/uploads/${req.user._id}/${file.filename}`,
                type: req.body.documentType || 'other',
            }));
            application.documents.push(...newDocs);
        }

        await application.save();

        res.status(200).json({
            success: true,
            message: 'Draft saved successfully',
            data: application,
        });
    } catch (error) {
        next(error);
    }
};

/**
 * @desc    Delete draft application
 * @route   DELETE /api/applications/:id/draft
 * @access  Private (PwD User)
 */
const deleteDraft = async (req, res, next) => {
    try {
        const application = await Application.findOne({ _id: req.params.id, applicant: req.user._id });

        if (!application) {
            return res.status(404).json({
                success: false,
                message: 'Draft application not found',
            });
        }

        if (application.status !== 'DRAFT') {
            return res.status(400).json({
                success: false,
                message: 'Only draft applications can be deleted',
            });
        }

        await Application.findByIdAndDelete(req.params.id);

        res.json({
            success: true,
            message: 'Draft application deleted successfully',
        });
    } catch (error) {
        next(error);
    }
};

/**
 * @desc    Submit existing draft application
 * @route   POST /api/applications/:id/submit-draft
 * @access  Private (PwD User)
 */
const submitDraft = async (req, res, next) => {
    try {
        const application = await Application.findOne({ _id: req.params.id, applicant: req.user._id });

        if (!application) {
            return res.status(404).json({
                success: false,
                message: 'Draft application not found',
            });
        }

        if (application.status !== 'DRAFT') {
            return res.status(400).json({
                success: false,
                message: 'Application has already been submitted',
            });
        }

        const blocker = await getApplyBlocker(req.user._id, application._id);
        if (blocker) {
            return res.status(400).json({
                success: false,
                message: `Cannot submit application — ${blocker}`,
            });
        }

        const {
            disabilityType,
            disabilityDescription,
            congenitalOrAcquired,
            applicantName,
            dateOfBirth,
            gender,
            address,
            phone,
        } = req.body;

        if (disabilityType) application.disabilityType = disabilityType;
        if (disabilityDescription) application.disabilityDescription = disabilityDescription;
        if (congenitalOrAcquired) application.congenitalOrAcquired = congenitalOrAcquired;
        if (applicantName) application.applicantName = applicantName;
        if (dateOfBirth) application.dateOfBirth = dateOfBirth;
        if (gender) application.gender = gender;
        if (address) application.address = address;
        if (phone) application.phone = phone;
        applyVerifiedIdentity(application, req.user);

        if (!application.disabilityType || !application.disabilityDescription) {
            return res.status(400).json({
                success: false,
                message: 'Please complete all required disability details before submitting',
            });
        }

        application.status = 'SUBMITTED';
        application._statusChangedBy = req.user._id;
        application._statusChangedByRole = 'PWD_USER';
        application._statusRemarks = 'Draft submitted as formal application';

        if (req.files && req.files.length > 0) {
            const newDocs = req.files.map((file) => ({
                name: file.originalname,
                url: `/uploads/${req.user._id}/${file.filename}`,
                type: req.body.documentType || 'other',
            }));
            application.documents.push(...newDocs);
        }

        await application.save();

        res.json({
            success: true,
            message: 'Application submitted successfully',
            data: application,
        });
    } catch (error) {
        if (isDuplicateActiveError(error)) {
            return res.status(400).json({ success: false, message: DUPLICATE_ACTIVE_MESSAGE });
        }
        next(error);
    }
};

/**
 * @desc    Get current user's applications
 * @route   GET /api/applications/my
 * @access  Private (PwD User)
 */
const getMyApplications = async (req, res, next) => {
    try {
        if (!req.user || !req.user._id) {
            return res.status(401).json({
                success: false,
                message: 'User authentication required',
            });
        }

        const applications = await Application.find({ applicant: req.user._id })
            .populate('assignedDoctor', 'name specialization hospital')
            .populate('reviewedBy', 'name institution')
            .sort({ createdAt: -1 });

        res.json({
            success: true,
            count: applications.length,
            data: applications,
        });
    } catch (error) {
        next(error);
    }
};

/**
 * @desc    Get single application
 * @route   GET /api/applications/:id
 * @access  Private
 */
const getApplication = async (req, res, next) => {
    try {
        const application = await Application.findById(req.params.id)
            .populate('applicant', 'name email phone identityVerification.status identityVerification.method identityVerification.verifiedAt')
            .populate('assignedDoctor', 'name specialization hospital')
            .populate('reviewedBy', 'name institution designation');

        if (!application) {
            return res.status(404).json({
                success: false,
                message: 'Application not found',
            });
        }

        // Access control: PwD users only see own applications, Doctors only see assigned applications
        if (
            req.user.role === 'PWD_USER' &&
            application.applicant._id.toString() !== req.user._id.toString()
        ) {
            return res.status(403).json({
                success: false,
                message: 'Not authorized to view this application',
            });
        }

        if (
            req.user.role === 'DOCTOR' &&
            (!application.assignedDoctor || application.assignedDoctor._id.toString() !== req.user._id.toString())
        ) {
            return res.status(403).json({
                success: false,
                message: 'Not authorized to view this application',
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
 * @desc    Upload documents for application
 * @route   POST /api/applications/:id/documents
 * @access  Private (PwD User)
 */
const uploadDocuments = async (req, res, next) => {
    try {
        const application = await Application.findById(req.params.id);

        if (!application) {
            return res.status(404).json({
                success: false,
                message: 'Application not found',
            });
        }

        if (application.applicant.toString() !== req.user._id.toString()) {
            return res.status(403).json({
                success: false,
                message: 'Not authorized',
            });
        }

        // Strict upload restrictions
        if (application.status === 'APPROVED') {
            return res.status(400).json({
                success: false,
                message: 'Cannot upload documents after Final Approval',
            });
        }

        if (['REJECTED', 'DOCTOR_REJECTED'].includes(application.status)) {
            return res.status(400).json({
                success: false,
                message: 'Cannot upload documents after Final Rejection',
            });
        }

        if (application.status !== 'DOCUMENTS_REQUESTED') {
            return res.status(400).json({
                success: false,
                message: 'Document upload is only permitted when additional documents are requested by the doctor',
            });
        }

        if (!req.files || req.files.length === 0) {
            return res.status(400).json({
                success: false,
                message: 'No files uploaded',
            });
        }

        const newDocs = req.files.map((file) => ({
            name: file.originalname,
            url: `/uploads/${req.user._id}/${file.filename}`,
            type: req.body.documentType || 'other',
        }));

        application.documents.push(...newDocs);
        await application.save();

        res.json({
            success: true,
            data: application,
        });
    } catch (error) {
        next(error);
    }
};

/**
 * @desc    Get all applications (Admin)
 * @route   GET /api/applications
 * @access  Private (Admin)
 */
const getAllApplications = async (req, res, next) => {
    try {
        const { status, page = 1, limit = 20 } = req.query;
        const query = {};

        if (status) {
            query.status = status;
        }

        const applications = await Application.find(query)
            .populate('applicant', 'name email phone')
            .populate('assignedDoctor', 'name specialization')
            .populate('reviewedBy', 'name')
            .sort({ createdAt: -1 })
            .skip((page - 1) * limit)
            .limit(parseInt(limit));

        const total = await Application.countDocuments(query);

        res.json({
            success: true,
            count: applications.length,
            total,
            totalPages: Math.ceil(total / limit),
            currentPage: parseInt(page),
            data: applications,
        });
    } catch (error) {
        next(error);
    }
};

/**
 * @desc    Start review of application (Admin)
 * @route   PUT /api/applications/:id/review
 * @access  Private (Admin)
 */
const reviewApplication = async (req, res, next) => {
    try {
        const application = await Application.findById(req.params.id);

        if (!application) {
            return res.status(404).json({
                success: false,
                message: 'Application not found',
            });
        }

        if (application.status !== 'SUBMITTED') {
            return res.status(400).json({
                success: false,
                message: `Application cannot be reviewed — current status: ${application.status}`,
            });
        }

        application.status = 'UNDER_REVIEW';
        application.reviewedBy = req.user._id;
        application._statusChangedBy = req.user._id;
        application._statusChangedByRole = req.user.role;
        application._statusRemarks = req.body.remarks || 'Application is under review';
        await application.save();

        res.json({
            success: true,
            data: application,
        });
    } catch (error) {
        next(error);
    }
};

/**
 * @desc    Assign doctor to application (Admin)
 * @route   PUT /api/applications/:id/assign-doctor
 * @access  Private (Admin)
 */
const assignDoctor = async (req, res, next) => {
    try {
        const { doctorId } = req.body;

        const application = await Application.findById(req.params.id);
        if (!application) {
            return res.status(404).json({
                success: false,
                message: 'Application not found',
            });
        }

        if (!['UNDER_REVIEW', 'SUBMITTED'].includes(application.status)) {
            return res.status(400).json({
                success: false,
                message: `Cannot assign doctor — current status: ${application.status}`,
            });
        }

        const doctor = await Doctor.findById(doctorId);
        if (!doctor) {
            return res.status(404).json({
                success: false,
                message: 'Doctor not found',
            });
        }

        if (doctor.isActive === false) {
            return res.status(400).json({
                success: false,
                message: `Dr. ${doctor.name} is deactivated and cannot be assigned new cases`,
            });
        }

        application.assignedDoctor = doctorId;
        application.status = 'DOCTOR_ASSIGNED';
        application.reviewedBy = req.user._id;
        application._statusChangedBy = req.user._id;
        application._statusChangedByRole = req.user.role;
        application._statusRemarks = `Doctor ${doctor.name} assigned`;
        await application.save();

        // Add to doctor's assigned cases
        if (!doctor.assignedCases.includes(application._id)) {
            doctor.assignedCases.push(application._id);
            await doctor.save();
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
 * @desc    Schedule assessment (Admin)
 * @route   PUT /api/applications/:id/schedule
 * @access  Private (Admin)
 */
const scheduleAssessment = async (req, res, next) => {
    try {
        // assessmentDate = slot START as an absolute ISO instant (computed in the admin's browser)
        // assessmentEndAt = slot END as an absolute ISO instant (optional; defaults to start + 1h)
        const { assessmentDate, assessmentEndAt, assessmentTimeSlot } = req.body;

        const application = await Application.findById(req.params.id);
        if (!application) {
            return res.status(404).json({
                success: false,
                message: 'Application not found',
            });
        }

        const isSlotPassed = (() => {
            if (application.status !== 'ASSESSMENT_SCHEDULED' || !application.assessmentDate) return false;
            const { endTs } = getAssessmentWindow(application);
            return Boolean(endTs) && endTs < Date.now();
        })();

        const canReschedule = application.status === 'ASSESSMENT_SCHEDULED' && (application.rescheduleRequest?.requested || isSlotPassed);
        if (!['DOCTOR_ASSIGNED', 'SECONDARY_REVIEW'].includes(application.status) && !canReschedule) {
            return res.status(400).json({
                success: false,
                message: `Cannot schedule assessment — current status: ${application.status}`,
            });
        }

        // Doctor MUST approve documents before assessment can be scheduled
        if (!application.documentsApprovedByDoctor) {
            return res.status(400).json({
                success: false,
                message: 'Cannot schedule assessment — applicant documents must be reviewed and approved by the assigned doctor first',
            });
        }

        if (!assessmentDate) {
            return res.status(400).json({
                success: false,
                message: 'Please select an assessment date and time slot',
            });
        }

        const scheduledTime = new Date(assessmentDate);
        if (isNaN(scheduledTime.getTime())) {
            return res.status(400).json({
                success: false,
                message: 'Invalid assessment date format',
            });
        }

        if (scheduledTime.getTime() < Date.now() - 5 * 60 * 1000) {
            return res.status(400).json({
                success: false,
                message: 'Assessment date and time cannot be in the past',
            });
        }

        const slotEnd = assessmentEndAt ? new Date(assessmentEndAt) : new Date(scheduledTime.getTime() + DEFAULT_SLOT_MS);
        if (isNaN(slotEnd.getTime()) || slotEnd <= scheduledTime || slotEnd - scheduledTime > MAX_SLOT_MS) {
            return res.status(400).json({
                success: false,
                message: 'Invalid assessment slot end time (must be after the start and at most 8 hours long)',
            });
        }

        application.assessmentDate = scheduledTime;
        application.assessmentStartAt = scheduledTime;
        application.assessmentEndAt = slotEnd;
        application.assessmentTimeSlot = assessmentTimeSlot || scheduledTime.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' });
        application.rescheduleRequest = { requested: false };
        application.status = 'ASSESSMENT_SCHEDULED';
        application._statusChangedBy = req.user._id;
        application._statusChangedByRole = req.user.role;
        application._statusRemarks = `${canReschedule ? 'Assessment rescheduled' : 'Assessment scheduled'} for ${scheduledTime.toLocaleDateString('en-IN')} (${application.assessmentTimeSlot})`;
        await application.save();

        res.json({
            success: true,
            data: application,
        });
    } catch (error) {
        next(error);
    }
};

/**
 * @desc    Final approve application (Admin)
 * @route   PUT /api/applications/:id/approve
 * @access  Private (Admin)
 */
const approveApplication = async (req, res, next) => {
    try {
        const application = await Application.findById(req.params.id);
        if (!application) {
            return res.status(404).json({
                success: false,
                message: 'Application not found',
            });
        }

        if (!['DOCTOR_APPROVED', 'ASSESSMENT_COMPLETED', 'EVALUATION_SUBMITTED'].includes(application.status)) {
            return res.status(400).json({
                success: false,
                message: `Cannot approve — current status: ${application.status}. Doctor evaluation must be submitted and approved first.`,
            });
        }

        // W-7: 0% is a valid assessment, so check for "missing", not "falsy"
        if (!application.doctorEvaluation?.submittedAt || application.doctorEvaluation.disabilityPercentage == null) {
            return res.status(400).json({
                success: false,
                message: 'Cannot approve — doctor evaluation not submitted',
            });
        }

        application.status = 'APPROVED';
        application.adminRemarks = req.body.remarks || 'Application approved';
        application.reviewedBy = req.user._id;
        application._statusChangedBy = req.user._id;
        application._statusChangedByRole = req.user.role;
        application._statusRemarks = req.body.remarks || 'Application approved by admin';
        await application.save();

        res.json({
            success: true,
            data: application,
        });
    } catch (error) {
        next(error);
    }
};

/**
 * @desc    Add admin remarks to application
 * @route   PUT /api/applications/:id/remarks
 * @access  Private (Admin)
 */
const addRemarks = async (req, res, next) => {
    try {
        const { remarks } = req.body;
        if (!remarks || !remarks.trim()) {
            return res.status(400).json({
                success: false,
                message: 'Remarks content is required',
            });
        }

        const application = await Application.findById(req.params.id);
        if (!application) {
            return res.status(404).json({
                success: false,
                message: 'Application not found',
            });
        }

        application.adminRemarks = remarks.trim();
        // W-15: the status does not change, so the pre-save hook would not log this —
        // record the remark in the timeline explicitly.
        application.statusHistory.push({
            status: application.status,
            changedBy: req.user._id,
            changedByRole: 'ADMIN',
            changedByModel: 'Admin',
            remarks: `Admin remark added: ${remarks.trim()}`,
            timestamp: new Date(),
            changedAt: new Date(),
        });
        await application.save();

        res.json({
            success: true,
            message: 'Remarks added successfully',
            data: application,
        });
    } catch (error) {
        next(error);
    }
};

/**
 * @desc    Reject application (Admin)
 * @route   PUT /api/applications/:id/reject
 * @access  Private (Admin)
 */
const rejectApplication = async (req, res, next) => {
    try {
        const application = await Application.findById(req.params.id);
        if (!application) {
            return res.status(404).json({
                success: false,
                message: 'Application not found',
            });
        }

        if (['APPROVED', 'REJECTED'].includes(application.status)) {
            return res.status(400).json({
                success: false,
                message: `Application already ${application.status.toLowerCase()}`,
            });
        }

        // W-11: same rules as the admin UI
        const isPreDoctorStage = ['SUBMITTED', 'UNDER_REVIEW'].includes(application.status) && !application.assignedDoctor;
        const isPostEvaluation = ['EVALUATION_SUBMITTED', 'DOCTOR_APPROVED', 'ASSESSMENT_COMPLETED'].includes(application.status);
        if (!ADMIN_REJECTABLE_STATUSES.includes(application.status) || (!isPreDoctorStage && !isPostEvaluation)) {
            return res.status(400).json({
                success: false,
                message: application.status === 'DOCTOR_REJECTED'
                    ? 'This case was rejected by the doctor — use "Accept Doctor Rejection" or the override instead.'
                    : `Cannot reject while the case is with the doctor (current status: ${application.status.replace(/_/g, ' ')}). Wait for the evaluation or reassign the doctor.`,
            });
        }

        const rejectRemarks = typeof req.body.remarks === 'string' ? req.body.remarks.trim() : '';
        if (!rejectRemarks) {
            return res.status(400).json({
                success: false,
                message: 'Remarks are required to reject an application',
            });
        }

        application.status = 'REJECTED';
        application.adminRemarks = rejectRemarks;
        application.reviewedBy = req.user._id;
        application._statusChangedBy = req.user._id;
        application._statusChangedByRole = req.user.role;
        application._statusRemarks = rejectRemarks;
        await application.save();

        res.json({
            success: true,
            data: application,
        });
    } catch (error) {
        next(error);
    }
};

/**
 * @desc    Get application status history audit trail
 * @route   GET /api/applications/:id/history
 * @access  Private (Applicant, Assigned Doctor, Admin)
 */
const getApplicationHistory = async (req, res, next) => {
    try {
        const application = await Application.findById(req.params.id)
            .select('applicant assignedDoctor status statusHistory')
            .populate({
                path: 'statusHistory.changedBy',
                select: 'name email institution specialization hospital designation',
            });

        if (!application) {
            return res.status(404).json({
                success: false,
                message: 'Application not found',
            });
        }

        // Access check
        const isApplicant = req.user.role === 'PWD_USER' && application.applicant.toString() === req.user._id.toString();
        const isAssignedDoctor = req.user.role === 'DOCTOR' && application.assignedDoctor && application.assignedDoctor.toString() === req.user._id.toString();
        const isAdmin = req.user.role === 'ADMIN';

        if (!isApplicant && !isAssignedDoctor && !isAdmin) {
            return res.status(403).json({
                success: false,
                message: 'Not authorized to view status history for this application',
            });
        }

        res.json({
            success: true,
            count: application.statusHistory ? application.statusHistory.length : 0,
            data: application.statusHistory || [],
        });
    } catch (error) {
        next(error);
    }
};

/**
 * @desc    Resubmit requested documents (Applicant)
 * @route   POST /api/applications/:id/resubmit-documents
 * @access  Private (PwD User)
 */
const resubmitDocuments = async (req, res, next) => {
    try {
        const application = await Application.findById(req.params.id);

        if (!application) {
            return res.status(404).json({
                success: false,
                message: 'Application not found',
            });
        }

        if (application.applicant.toString() !== req.user._id.toString()) {
            return res.status(403).json({
                success: false,
                message: 'Not authorized',
            });
        }

        if (application.status !== 'DOCUMENTS_REQUESTED') {
            return res.status(400).json({
                success: false,
                message: 'Document resubmission is only allowed when additional documents are requested',
            });
        }

        if (!req.files || req.files.length === 0) {
            return res.status(400).json({
                success: false,
                message: 'Please attach at least one document to resubmit',
            });
        }

        const newDocs = req.files.map((file) => ({
            name: file.originalname,
            url: `/uploads/${req.user._id}/${file.filename}`,
            type: req.body.documentType || 'other',
            uploadedAt: new Date(),
        }));

        application.documents.push(...newDocs);

        // Update latest revision record with resubmission timestamp
        if (application.documentRevisions && application.documentRevisions.length > 0) {
            const latestRev = application.documentRevisions[application.documentRevisions.length - 1];
            latestRev.resubmittedAt = new Date();
        }

        // Auto-route back to doctor for document review (DOCTOR_ASSIGNED or SECONDARY_REVIEW)
        application.status = application.isSecondaryReview ? 'SECONDARY_REVIEW' : 'DOCTOR_ASSIGNED';
        application.documentsApprovedByDoctor = false;
        application._statusChangedBy = req.user._id;
        application._statusChangedByRole = 'PWD_USER';
        application._statusRemarks = 'Requested documents resubmitted by applicant. Pending doctor document approval.';
        await application.save();

        res.json({
            success: true,
            message: 'Documents resubmitted successfully. Application routed back to assigned doctor.',
            data: application,
        });
    } catch (error) {
        next(error);
    }
};

/**
 * @desc    Accept doctor rejection (Medical Authority / Admin)
 * @route   PUT /api/applications/:id/accept-rejection
 * @access  Private (Admin)
 */
const acceptDoctorRejection = async (req, res, next) => {
    try {
        const application = await Application.findById(req.params.id);

        if (!application) {
            return res.status(404).json({
                success: false,
                message: 'Application not found',
            });
        }

        if (application.status !== 'DOCTOR_REJECTED') {
            return res.status(400).json({
                success: false,
                message: 'Accept rejection action is only applicable for doctor-rejected applications',
            });
        }

        const remarks = req.body.remarks?.trim() || 'Doctor rejection accepted by Medical Authority';

        application.status = 'REJECTED';
        application.adminRemarks = remarks;
        application.reviewedBy = req.user._id;
        application._statusChangedBy = req.user._id;
        application._statusChangedByRole = 'ADMIN';
        application._statusRemarks = remarks;
        await application.save();

        res.json({
            success: true,
            message: 'Doctor rejection accepted. Application finalized as REJECTED.',
            data: application,
        });
    } catch (error) {
        next(error);
    }
};

/**
 * @desc    Override doctor rejection & reassign to second doctor (Medical Authority / Admin)
 * @route   PUT /api/applications/:id/override-reassign
 * @access  Private (Admin)
 */
const overrideAndReassign = async (req, res, next) => {
    try {
        const { doctorId, remarks } = req.body;

        const application = await Application.findById(req.params.id);

        if (!application) {
            return res.status(404).json({
                success: false,
                message: 'Application not found',
            });
        }

        if (!['DOCTOR_REJECTED', 'EVALUATION_SUBMITTED', 'DOCTOR_APPROVED'].includes(application.status)) {
            return res.status(400).json({
                success: false,
                message: 'Medical Authority re-assignment is only allowed for doctor-rejected or evaluated applications',
            });
        }

        if (!remarks || !remarks.trim()) {
            return res.status(400).json({
                success: false,
                message: 'Mandatory remarks required for Medical Authority override re-assignment',
            });
        }

        if (application.isOverrideApplied || application.overrideCount >= 1) {
            return res.status(400).json({
                success: false,
                message: 'Medical Authority override has already been exercised once for this application. Re-assignment is not permitted.',
            });
        }

        const newDoctor = await Doctor.findById(doctorId);
        if (!newDoctor) {
            return res.status(404).json({
                success: false,
                message: 'Target doctor not found',
            });
        }

        if (newDoctor.isActive === false) {
            return res.status(400).json({
                success: false,
                message: `Dr. ${newDoctor.name} is deactivated and cannot be assigned new cases`,
            });
        }

        // Prevent assigning the same doctor who previously rejected
        const isSameAssigned = application.assignedDoctor && application.assignedDoctor.toString() === doctorId.toString();
        const isPreviousDoctor = application.previousDoctors?.some((pd) => pd.doctor?.toString() === doctorId.toString());

        if (isSameAssigned || isPreviousDoctor) {
            return res.status(400).json({
                success: false,
                message: 'Cannot reassign application to the same doctor who previously evaluated/rejected it',
            });
        }

        // W-10: archive the first doctor's evaluation and clear the old schedule, so the
        // secondary review starts clean and screens don't show it as "completed".
        if (application.doctorEvaluation?.submittedAt) {
            const ev = application.doctorEvaluation;
            application.evaluationHistory.push({
                doctor: application.assignedDoctor,
                disabilityType: ev.disabilityType,
                disabilityPercentage: ev.disabilityPercentage,
                conditionNature: ev.conditionNature,
                reassessmentDate: ev.reassessmentDate,
                notes: ev.notes,
                supportingDocuments: (ev.supportingDocuments || []).map((d) => ({
                    name: d.name, url: d.url, type: d.type, uploadedAt: d.uploadedAt,
                })),
                submittedAt: ev.submittedAt,
                assessmentDate: application.assessmentDate,
                assessmentTimeSlot: application.assessmentTimeSlot,
                archivedAt: new Date(),
                archivedReason: `Medical Authority override: ${remarks.trim()}`,
            });
        }
        application.doctorEvaluation = undefined;
        clearAssessmentSchedule(application);

        application.assignedDoctor = doctorId;
        application.isSecondaryReview = true;
        application.isOverrideApplied = true;
        application.overrideCount = (application.overrideCount || 0) + 1;
        application.documentsApprovedByDoctor = false;
        application.status = 'SECONDARY_REVIEW';
        application.reviewedBy = req.user._id;
        application.adminRemarks = remarks.trim();

        application._statusChangedBy = req.user._id;
        application._statusChangedByRole = 'ADMIN';
        application._statusRemarks = `Medical Authority Override: Reassigned to Dr. ${newDoctor.name} for Secondary Review. Remarks: ${remarks.trim()}`;
        await application.save();

        if (!newDoctor.assignedCases.includes(application._id)) {
            newDoctor.assignedCases.push(application._id);
            await newDoctor.save();
        }

        res.json({
            success: true,
            message: `Medical Authority override exercised. Reassigned to Dr. ${newDoctor.name} for Secondary Review.`,
            data: application,
        });
    } catch (error) {
        next(error);
    }
};

/**
 * @desc    Replace the assigned doctor on an in-progress case (doctor unavailable,
 *          deactivated, conflict of interest, ...). This is an administrative swap,
 *          not a Medical Authority override, so it does not use up the one-time override.
 * @route   PUT /api/applications/:id/reassign-doctor
 * @access  Private (Admin)
 */
const reassignDoctor = async (req, res, next) => {
    try {
        const { doctorId, remarks } = req.body;
        const trimmedRemarks = (remarks || '').trim();

        if (!doctorId) {
            return res.status(400).json({ success: false, message: 'Please select the new doctor' });
        }
        if (!trimmedRemarks) {
            return res.status(400).json({ success: false, message: 'A reason is required to reassign the doctor' });
        }

        const application = await Application.findById(req.params.id);
        if (!application) {
            return res.status(404).json({ success: false, message: 'Application not found' });
        }

        if (!REASSIGNABLE_STATUSES.includes(application.status)) {
            return res.status(400).json({
                success: false,
                message: `Doctor can only be reassigned while the case is with the doctor (current status: ${application.status}). Use the Medical Authority override after an evaluation or rejection.`,
            });
        }

        const newDoctor = await Doctor.findById(doctorId);
        if (!newDoctor) {
            return res.status(404).json({ success: false, message: 'Target doctor not found' });
        }
        if (newDoctor.isActive === false) {
            return res.status(400).json({
                success: false,
                message: `Dr. ${newDoctor.name} is deactivated and cannot be assigned new cases`,
            });
        }

        const currentDoctorId = application.assignedDoctor ? application.assignedDoctor.toString() : null;
        if (currentDoctorId === newDoctor._id.toString()) {
            return res.status(400).json({ success: false, message: 'This doctor is already assigned to the case' });
        }
        if (application.previousDoctors?.some((pd) => pd.doctor?.toString() === newDoctor._id.toString())) {
            return res.status(400).json({
                success: false,
                message: 'Cannot reassign to a doctor who previously rejected this application',
            });
        }

        // Old doctor may have been deleted before soft-delete existed — tolerate that
        const oldDoctor = currentDoctorId ? await Doctor.findById(currentDoctorId).select('name') : null;
        const oldDoctorLabel = oldDoctor ? `Dr. ${oldDoctor.name}` : 'an unavailable doctor';
        const previousStatus = application.status;

        application.assignedDoctor = newDoctor._id;
        // The new doctor must review the documents themselves before anything is scheduled
        application.documentsApprovedByDoctor = false;
        clearAssessmentSchedule(application);
        // While waiting on the applicant for documents, keep that status; otherwise
        // send the case back to the new doctor's document review.
        if (previousStatus !== 'DOCUMENTS_REQUESTED') {
            application.status = application.isSecondaryReview ? 'SECONDARY_REVIEW' : 'DOCTOR_ASSIGNED';
        }
        application.reviewedBy = req.user._id;

        const historyRemarks = `Doctor reassigned from ${oldDoctorLabel} to Dr. ${newDoctor.name}. Reason: ${trimmedRemarks}`;
        if (application.status !== previousStatus) {
            application._statusChangedBy = req.user._id;
            application._statusChangedByRole = 'ADMIN';
            application._statusRemarks = historyRemarks;
        } else {
            // Status unchanged, so the pre-save hook won't log it — record it explicitly
            application.statusHistory.push({
                status: application.status,
                changedBy: req.user._id,
                changedByRole: 'ADMIN',
                changedByModel: 'Admin',
                remarks: historyRemarks,
                timestamp: new Date(),
                changedAt: new Date(),
            });
        }
        await application.save();

        if (currentDoctorId) {
            await Doctor.updateOne({ _id: currentDoctorId }, { $pull: { assignedCases: application._id } });
        }
        await Doctor.updateOne({ _id: newDoctor._id }, { $addToSet: { assignedCases: application._id } });

        res.json({
            success: true,
            message: `Case reassigned to Dr. ${newDoctor.name}. The new doctor must review the documents before the assessment is scheduled.`,
            data: application,
        });
    } catch (error) {
        next(error);
    }
};

/**
 * @desc    Applicant requests Medical Authority to reschedule assessment
 * @route   POST /api/applications/:id/request-reschedule
 * @access  Private (PwD User)
 */
const requestReschedule = async (req, res, next) => {
    try {
        const { reason } = req.body;
        const application = await Application.findById(req.params.id)
            .populate('assignedDoctor', 'name specialization institution');

        if (!application) {
            return res.status(404).json({
                success: false,
                message: 'Application not found',
            });
        }

        if (application.applicant.toString() !== req.user._id.toString()) {
            return res.status(403).json({
                success: false,
                message: 'Not authorized for this application',
            });
        }

        if (application.status !== 'ASSESSMENT_SCHEDULED' || !application.assessmentDate) {
            return res.status(400).json({
                success: false,
                message: 'Reschedule can only be requested when an assessment is scheduled',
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
            requestedByRole: 'PWD_USER',
            reason: trimmedReason,
        };
        application.statusHistory.push({
            status: application.status,
            changedBy: req.user._id,
            changedByRole: 'PWD_USER',
            changedByModel: 'User',
            remarks: `Applicant requested assessment reschedule: ${trimmedReason}`,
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

/**
 * @desc    Admin dashboard overview: real counts per status plus the cases that need
 *          the Medical Authority's attention (W-12 overdue assessments, W-13 approved
 *          without a certificate, reschedule requests, doctor rejections).
 * @route   GET /api/applications/admin/overview
 * @access  Private (Admin)
 */
const getAdminOverview = async (req, res, next) => {
    try {
        const NO_SHOW_GRACE_MS = 24 * 60 * 60 * 1000;
        const now = Date.now();
        const LIST_FIELDS = 'applicantName disabilityType status assessmentDate assessmentTimeSlot assessmentStartAt assessmentEndAt rescheduleRequest updatedAt createdAt assignedDoctor';

        const [statusCounts, approvedApps, scheduled, rescheduleRequests, doctorRejected, certCounts] = await Promise.all([
            Application.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
            Application.find({ status: 'APPROVED' }).select('_id applicantName disabilityType updatedAt').lean(),
            Application.find({ status: 'ASSESSMENT_SCHEDULED', 'rescheduleRequest.requested': { $ne: true } })
                .select(LIST_FIELDS).populate('assignedDoctor', 'name').lean(),
            Application.find({ status: 'ASSESSMENT_SCHEDULED', 'rescheduleRequest.requested': true })
                .select(LIST_FIELDS).populate('assignedDoctor', 'name').sort({ 'rescheduleRequest.requestedAt': 1 }).lean(),
            Application.find({ status: 'DOCTOR_REJECTED' })
                .select(LIST_FIELDS).populate('assignedDoctor', 'name').sort({ updatedAt: 1 }).lean(),
            Certificate.aggregate([{ $group: { _id: { status: '$status', chain: '$blockchainStatus' }, count: { $sum: 1 } } }]),
        ]);

        const byStatus = Object.fromEntries(statusCounts.map((s) => [s._id, s.count]));
        const total = Object.entries(byStatus).filter(([k]) => k !== 'DRAFT').reduce((sum, [, n]) => sum + n, 0);

        // W-13: approved applications whose latest certificate is missing, pending or failed
        const latestCerts = await Certificate.aggregate([
            { $match: { application: { $in: approvedApps.map((a) => a._id) } } },
            { $sort: { createdAt: -1 } },
            { $group: { _id: '$application', blockchainStatus: { $first: '$blockchainStatus' }, status: { $first: '$status' } } },
        ]);
        const latestByApp = new Map(latestCerts.map((c) => [c._id.toString(), c]));
        const awaitingCertificate = approvedApps
            .map((a) => ({ ...a, certificate: latestByApp.get(a._id.toString()) || null }))
            .filter((a) => !a.certificate || ['PENDING', 'FAILED', 'NONE'].includes(a.certificate.blockchainStatus))
            .map((a) => ({
                ...a,
                certificateState: a.certificate ? a.certificate.blockchainStatus : 'NOT_GENERATED',
            }));

        // W-12: slot ended more than a day ago and nobody asked for a reschedule
        const overdueAssessments = scheduled.filter((a) => {
            const { endTs } = getAssessmentWindow(a);
            return endTs && endTs + NO_SHOW_GRACE_MS < now;
        });

        const certs = { active: 0, revoked: 0, pending: 0, failed: 0 };
        certCounts.forEach(({ _id, count }) => {
            if (_id.status === 'revoked') certs.revoked += count;
            else if (_id.chain === 'CONFIRMED') certs.active += count;
            else if (_id.chain === 'FAILED') certs.failed += count;
            else certs.pending += count;
        });

        res.json({
            success: true,
            data: {
                stats: {
                    total,
                    byStatus,
                    inProgress: IN_PROGRESS_STATUSES.reduce((sum, st) => sum + (byStatus[st] || 0), 0),
                    newSubmissions: (byStatus.SUBMITTED || 0) + (byStatus.UNDER_REVIEW || 0),
                    approved: byStatus.APPROVED || 0,
                    rejected: byStatus.REJECTED || 0,
                    certificates: certs,
                },
                attention: {
                    awaitingCertificate,
                    overdueAssessments,
                    rescheduleRequests,
                    doctorRejected,
                },
            },
        });
    } catch (error) {
        next(error);
    }
};

module.exports = {
    getAdminOverview,
    submitApplication,
    saveDraft,
    deleteDraft,
    submitDraft,
    getMyApplications,
    getApplication,
    uploadDocuments,
    resubmitDocuments,
    getAllApplications,
    reviewApplication,
    assignDoctor,
    scheduleAssessment,
    approveApplication,
    rejectApplication,
    addRemarks,
    acceptDoctorRejection,
    overrideAndReassign,
    reassignDoctor,
    getApplicationHistory,
    requestReschedule,
};
