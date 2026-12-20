const fs = require('fs');
const Application = require('../models/Application');
const { resolveUploadPath } = require('../utils/uploadPaths');

/**
 * Who may read files attached to an application:
 *  - the applicant who owns it
 *  - the doctor currently assigned to it
 *  - any admin (Medical Authority)
 */
const canAccessApplicationFiles = (user, application) => {
    if (user.role === 'ADMIN') return true;
    if (user.role === 'PWD_USER') {
        return application.applicant.toString() === user._id.toString();
    }
    if (user.role === 'DOCTOR') {
        return Boolean(application.assignedDoctor) &&
            application.assignedDoctor.toString() === user._id.toString();
    }
    return false;
};

const sendStoredFile = (res, storedUrl, downloadName) => {
    const filePath = resolveUploadPath(storedUrl);
    if (!filePath || !fs.existsSync(filePath)) {
        return res.status(404).json({ success: false, message: 'File not found on server' });
    }
    // Inline so PDFs/images open in the browser; the frontend decides whether to download.
    const safeName = String(downloadName || 'document').replace(/["\r\n]/g, '');
    res.setHeader('Content-Disposition', `inline; filename="${safeName}"`);
    return res.sendFile(filePath);
};

const loadApplicationForFiles = async (req, res) => {
    const application = await Application.findById(req.params.appId)
        .select('applicant assignedDoctor documents doctorEvaluation.supportingDocuments');
    if (!application) {
        res.status(404).json({ success: false, message: 'Application not found' });
        return null;
    }
    if (!canAccessApplicationFiles(req.user, application)) {
        res.status(403).json({ success: false, message: 'Not authorized to access files for this application' });
        return null;
    }
    return application;
};

/**
 * @desc    Stream an applicant-uploaded document
 * @route   GET /api/files/applications/:appId/documents/:docId
 * @access  Private (owner applicant, assigned doctor, admin)
 */
const getApplicationDocument = async (req, res, next) => {
    try {
        const application = await loadApplicationForFiles(req, res);
        if (!application) return;

        const doc = application.documents.id(req.params.docId);
        if (!doc) {
            return res.status(404).json({ success: false, message: 'Document not found' });
        }
        return sendStoredFile(res, doc.url, doc.name);
    } catch (error) {
        next(error);
    }
};

/**
 * @desc    Stream a doctor's assessment evidence file
 * @route   GET /api/files/applications/:appId/evidence/:docId
 * @access  Private (owner applicant, assigned doctor, admin)
 */
const getEvaluationEvidence = async (req, res, next) => {
    try {
        const application = await loadApplicationForFiles(req, res);
        if (!application) return;

        const evidence = application.doctorEvaluation?.supportingDocuments || [];
        const doc = evidence.find((d) => d._id && d._id.toString() === req.params.docId);
        if (!doc) {
            return res.status(404).json({ success: false, message: 'Evidence file not found' });
        }
        return sendStoredFile(res, doc.url, doc.name);
    } catch (error) {
        next(error);
    }
};

module.exports = {
    canAccessApplicationFiles,
    sendStoredFile,
    getApplicationDocument,
    getEvaluationEvidence,
};
