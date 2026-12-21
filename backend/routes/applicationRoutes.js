const express = require('express');
const router = express.Router();
const {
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
} = require('../controllers/applicationController');
const { protect, authorize } = require('../middleware/auth');
const upload = require('../middleware/upload');

// PwD User routes
router.post('/', protect, authorize('PWD_USER'), upload.verifiedArray('documents', 5), submitApplication);
router.post('/draft', protect, authorize('PWD_USER'), upload.verifiedArray('documents', 5), saveDraft);
router.delete('/:id/draft', protect, authorize('PWD_USER'), deleteDraft);
router.post('/:id/submit-draft', protect, authorize('PWD_USER'), upload.verifiedArray('documents', 5), submitDraft);
router.get('/my', protect, authorize('PWD_USER'), getMyApplications);

// Admin overview — declared before '/:id' so "admin" is not read as an application id
router.get('/admin/overview', protect, authorize('ADMIN'), getAdminOverview);

// Shared routes (authenticated users with role checks)
router.get('/:id', protect, getApplication);
router.get('/:id/history', protect, getApplicationHistory);

// Document upload & resubmission
router.post('/:id/documents', protect, authorize('PWD_USER'), upload.verifiedArray('documents', 5), uploadDocuments);
router.post('/:id/resubmit-documents', protect, authorize('PWD_USER'), upload.verifiedArray('documents', 5), resubmitDocuments);
router.post('/:id/request-reschedule', protect, authorize('PWD_USER'), requestReschedule);

// Admin routes
router.get('/', protect, authorize('ADMIN'), getAllApplications);
router.put('/:id/review', protect, authorize('ADMIN'), reviewApplication);
router.put('/:id/assign-doctor', protect, authorize('ADMIN'), assignDoctor);
router.put('/:id/schedule', protect, authorize('ADMIN'), scheduleAssessment);
router.put('/:id/approve', protect, authorize('ADMIN'), approveApplication);
router.put('/:id/reject', protect, authorize('ADMIN'), rejectApplication);
router.put('/:id/remarks', protect, authorize('ADMIN'), addRemarks);
router.put('/:id/accept-rejection', protect, authorize('ADMIN'), acceptDoctorRejection);
router.put('/:id/override-reassign', protect, authorize('ADMIN'), overrideAndReassign);
router.put('/:id/reassign-doctor', protect, authorize('ADMIN'), reassignDoctor);

module.exports = router;
