const express = require('express');
const router = express.Router();
const {
    getAssignedCases,
    getCaseDetail,
    submitEvaluation,
    verifyDocument,
    submitDoctorDecision,
    requestReschedule,
} = require('../controllers/doctorController');
const { protect, authorize } = require('../middleware/auth');
const upload = require('../middleware/upload');

// All doctor routes require DOCTOR role
router.use(protect, authorize('DOCTOR'));

router.get('/cases', getAssignedCases);
router.get('/cases/:id', getCaseDetail);
router.put('/cases/:id/evaluate', upload.verifiedArray('evidence', 5), submitEvaluation);
router.post('/cases/:id/decision', submitDoctorDecision);
router.post('/cases/:id/request-reschedule', requestReschedule);
router.put('/cases/:id/documents/:docId/verify', verifyDocument);

module.exports = router;
