const express = require('express');
const router = express.Router();
const {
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
} = require('../controllers/applicationController');
const { protect, authorize } = require('../middleware/auth');
const upload = require('../middleware/upload');

// PwD User routes
router.post('/', protect, authorize('PWD_USER'), upload.array('documents', 5), submitApplication);
router.get('/my', protect, authorize('PWD_USER'), getMyApplications);

// Shared routes (authenticated users with role checks)
router.get('/:id', protect, getApplication);
router.get('/:id/history', protect, getApplicationHistory);

// Document upload & resubmission
router.post('/:id/documents', protect, authorize('PWD_USER'), upload.array('documents', 5), uploadDocuments);
router.post('/:id/resubmit-documents', protect, authorize('PWD_USER'), upload.array('documents', 5), resubmitDocuments);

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

module.exports = router;
