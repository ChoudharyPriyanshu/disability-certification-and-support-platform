const express = require('express');
const router = express.Router();
const { getApplicationDocument, getEvaluationEvidence } = require('../controllers/fileController');
const { protect } = require('../middleware/auth');

// All uploaded medical/identity files are served only through these
// authenticated, ownership-checked endpoints (never as public static files).
router.get('/applications/:appId/documents/:docId', protect, getApplicationDocument);
router.get('/applications/:appId/evidence/:docId', protect, getEvaluationEvidence);

module.exports = router;
