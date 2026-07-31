const crypto = require('crypto');

/**
 * Generate a deterministic SHA-256 hash of core certificate content
 * (certificate number, applicant ID, disability type, disability percentage, issue date)
 */
const generateHash = (certificateData) => {
    const coreData = {
        certificateNumber: String(certificateData.certificateNumber || ''),
        applicantId: String(certificateData.applicantId || certificateData.user || ''),
        disabilityType: String(certificateData.disabilityType || ''),
        disabilityPercentage: Number(certificateData.disabilityPercentage || 0),
        issuedDate: certificateData.issuedDate
            ? new Date(certificateData.issuedDate).toISOString().split('T')[0]
            : '',
    };

    const dataString = JSON.stringify(coreData);
    return crypto.createHash('sha256').update(dataString).digest('hex');
};

module.exports = generateHash;
