const Application = require('../models/Application');
const Doctor = require('../models/Doctor');

/**
 * @desc    Submit new application
 * @route   POST /api/applications
 * @access  Private (PwD User)
 */
const submitApplication = async (req, res, next) => {
    try {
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

        const application = await Application.create({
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
            statusHistory: [
                {
                    status: 'SUBMITTED',
                    changedAt: new Date(),
                    timestamp: new Date(),
                    changedBy: req.user._id,
                    changedByRole: 'PWD_USER',
                    changedByModel: 'User',
                    remarks: 'Application submitted',
                },
            ],
        });

        // Handle document uploads if files were attached
        if (req.files && req.files.length > 0) {
            application.documents = req.files.map((file) => ({
                name: file.originalname,
                url: `/uploads/${req.user._id}/${file.filename}`,
                type: req.body.documentType || 'other',
            }));
            await application.save();
        }

        res.status(201).json({
            success: true,
            data: application,
        });
    } catch (error) {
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
            .populate('applicant', 'name email phone')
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
        const { assessmentDate, assessmentTimeSlot } = req.body;

        const application = await Application.findById(req.params.id);
        if (!application) {
            return res.status(404).json({
                success: false,
                message: 'Application not found',
            });
        }

        if (!['DOCTOR_ASSIGNED', 'SECONDARY_REVIEW'].includes(application.status)) {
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

        application.assessmentDate = scheduledTime;
        application.assessmentTimeSlot = assessmentTimeSlot || scheduledTime.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
        application.status = 'ASSESSMENT_SCHEDULED';
        application._statusChangedBy = req.user._id;
        application._statusChangedByRole = req.user.role;
        application._statusRemarks = `Assessment scheduled for ${scheduledTime.toLocaleDateString('en-IN')} (${application.assessmentTimeSlot})`;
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

        if (!['DOCTOR_APPROVED', 'ASSESSMENT_COMPLETED'].includes(application.status)) {
            return res.status(400).json({
                success: false,
                message: `Cannot approve — current status: ${application.status}. Doctor evaluation must be submitted and approved first.`,
            });
        }

        if (!application.doctorEvaluation || !application.doctorEvaluation.disabilityPercentage) {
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
        application._statusChangedBy = req.user._id;
        application._statusChangedByRole = req.user.role;
        application._statusRemarks = `Admin remark added: ${remarks.trim()}`;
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

        application.status = 'REJECTED';
        application.adminRemarks = req.body.remarks || 'Application rejected';
        application.reviewedBy = req.user._id;
        application._statusChangedBy = req.user._id;
        application._statusChangedByRole = req.user.role;
        application._statusRemarks = req.body.remarks || 'Application rejected';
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

        // Prevent assigning the same doctor who previously rejected
        const isSameAssigned = application.assignedDoctor && application.assignedDoctor.toString() === doctorId.toString();
        const isPreviousDoctor = application.previousDoctors?.some((pd) => pd.doctor?.toString() === doctorId.toString());

        if (isSameAssigned || isPreviousDoctor) {
            return res.status(400).json({
                success: false,
                message: 'Cannot reassign application to the same doctor who previously evaluated/rejected it',
            });
        }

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

module.exports = {
    submitApplication,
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
    getApplicationHistory,
};
