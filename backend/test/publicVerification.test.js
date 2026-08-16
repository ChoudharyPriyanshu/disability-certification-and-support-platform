const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const crypto = require('crypto');
const fs = require('fs');
const mongoose = require('mongoose');
const Certificate = require('../models/Certificate');
const Application = require('../models/Application');
const User = require('../models/User');
const Admin = require('../models/Admin');
const blockchainService = require('../services/blockchainService');
const { verifyCertificate } = require('../controllers/certificateController');

// Mock Express req & res objects
const createMockReqRes = (params) => {
    let responseData = null;
    let statusCode = 200;

    const req = { params: params || {} };
    const res = {
        status: (code) => {
            statusCode = code;
            return res;
        },
        json: (data) => {
            responseData = data;
            return res;
        },
    };

    return { req, res, getResult: () => ({ statusCode, data: responseData }) };
};

async function runVerificationTests() {
    console.log('==================================================');
    console.log(' SAKSHAM Public Verification Suite Verification');
    console.log('==================================================');

    try {
        // Connect to MongoDB
        if (mongoose.connection.readyState === 0) {
            await mongoose.connect(process.env.MONGO_URI);
            console.log(' ✅ Connected to MongoDB Test Cluster.');
        }

        // Test 1: Invalid/Empty Certificate ID -> INVALID
        console.log('\n[Test 1] Testing Invalid/Empty Certificate ID...');
        const { req: req1, res: res1, getResult: getResult1 } = createMockReqRes({ certificateId: '   ' });
        await verifyCertificate(req1, res1, (err) => { throw err; });
        const res1Data = getResult1().data;
        console.log(` ✅ Status Returned: ${res1Data.verificationStatus} (Expected: INVALID)`);
        if (res1Data.verificationStatus !== 'INVALID') throw new Error('Failed Test 1');

        // Test 2: Missing Certificate in MongoDB -> NOT_FOUND
        console.log('\n[Test 2] Testing Non-Existent Certificate in MongoDB...');
        const { req: req2, res: res2, getResult: getResult2 } = createMockReqRes({ certificateId: 'UDID-NON-EXISTENT-99999' });
        await verifyCertificate(req2, res2, (err) => { throw err; });
        const res2Data = getResult2().data;
        console.log(` ✅ Status Returned: ${res2Data.verificationStatus} (Expected: NOT_FOUND)`);
        if (res2Data.verificationStatus !== 'NOT_FOUND') throw new Error('Failed Test 2');

        // Test 3: Real On-Chain Certificate Verification -> VERIFIED
        console.log('\n[Test 3] Testing Real Polygon Amoy Verified Certificate...');
        // Find existing confirmed certificate in MongoDB or create a dummy test cert file
        const testCertId = `UDID-TEST-VERIFY-${Date.now()}`;
        const mockPdfDir = path.join(__dirname, '..', 'uploads', 'certificates');
        if (!fs.existsSync(mockPdfDir)) fs.mkdirSync(mockPdfDir, { recursive: true });

        const mockPdfPath = path.join(mockPdfDir, `certificate-${testCertId}.pdf`);
        const pdfContent = Buffer.from(`SAKSHAM-TEST-PDF-BYTES-${Date.now()}`);
        fs.writeFileSync(mockPdfPath, pdfContent);

        const pdfHash = crypto.createHash('sha256').update(pdfContent).digest('hex');

        // Issue on Polygon Amoy
        console.log(`Issuing real test certificate ${testCertId} to Polygon Amoy...`);
        const chainResult = await blockchainService.issueCertificateOnChain({
            certificateId: testCertId,
            certificateHash: pdfHash,
            authorityId: 'AUTH-TEST-ADMIN',
            doctorId: 'DOC-TEST-SPECIALIST',
            hospitalId: 'HOSP-TEST-AIIMS',
            disabilityCategory: 'Visual Impairment',
            disabilityPercentage: 80,
            version: 1,
        });

        // Create user & admin mocks for populate
        const dummyUser = await User.findOne() || await User.create({
            name: 'Test Applicant',
            email: `test-${Date.now()}@example.com`,
            password: 'Password123!',
            role: 'PWD_USER',
        });

        const dummyAdmin = await Admin.findOne() || await Admin.create({
            name: 'Medical Authority Admin',
            email: `admin-${Date.now()}@example.com`,
            password: 'Password123!',
            designation: 'Medical Authority Officer',
            institution: 'AIIMS Delhi',
        });

        const dummyApp = await Application.create({
            applicant: dummyUser._id,
            applicantName: 'Test Applicant',
            disabilityType: 'Visual',
            disabilityDescription: 'Test disability description for verification suite',
            status: 'APPROVED',
        });

        // Save Certificate in MongoDB
        const mongoCert = await Certificate.create({
            application: dummyApp._id,
            user: dummyUser._id,
            certificateNumber: testCertId,
            disabilityType: 'Visual Impairment',
            disabilityPercentage: 80,
            issuedBy: dummyAdmin._id,
            issuedDate: new Date(),
            pdfUrl: `/uploads/certificates/certificate-${testCertId}.pdf`,
            certificateHash: pdfHash,
            verificationHash: pdfHash,
            status: 'active',
            transactionHash: chainResult.transactionHash,
            contractAddress: chainResult.contractAddress,
            blockchainStatus: 'CONFIRMED',
            blockchainNetwork: chainResult.network,
            blockchainBlockNumber: chainResult.blockNumber,
            certificateVersion: 1,
            isVerified: true,
        });

        // Verify via Public Controller
        const { req: req3, res: res3, getResult: getResult3 } = createMockReqRes({ certificateId: testCertId });
        await verifyCertificate(req3, res3, (err) => { throw err; });
        const res3Data = getResult3().data;

        console.log(` ✅ Status Returned: ${res3Data.verificationStatus} (Expected: VERIFIED)`);
        console.log(' ✅ Public Response Payload:');
        console.log(`    - Certificate ID     : ${res3Data.certificateId}`);
        console.log(`    - Disability Category: ${res3Data.disabilityCategory}`);
        console.log(`    - Disability Pct (%) : ${res3Data.disabilityPercentage}`);
        console.log(`    - Issuing Authority  : ${res3Data.issuingAuthority}`);
        console.log(`    - Assessing Doctor   : ${res3Data.assessingDoctor}`);
        console.log(`    - Transaction Hash   : ${res3Data.transactionHash}`);
        console.log(`    - Contract Address   : ${res3Data.contractAddress}`);

        if (res3Data.verificationStatus !== 'VERIFIED') throw new Error('Failed Test 3: Expected VERIFIED');

        // Test 4: Verify Zero PII in Response
        console.log('\n[Test 4] Verifying Zero PII Exposure in Public Output...');
        const piiFields = ['applicantName', 'holderName', 'email', 'address', 'aadhaar', 'user', 'application', '_id'];
        for (const piiKey of piiFields) {
            if (res3Data[piiKey] !== undefined) {
                throw new Error(`SECURITY VULNERABILITY: Public response exposed PII field '${piiKey}'!`);
            }
        }
        console.log(' ✅ Zero PII Verification Passed!');

        // Test 5: Modified/Tampered PDF Detection -> TAMPERED
        console.log('\n[Test 5] Testing Modified/Tampered PDF File Detection...');
        // Overwrite PDF file bytes with tampered content
        fs.writeFileSync(mockPdfPath, Buffer.from('TAMPERED-FILE-BYTES-MODIFIED-BY-ATTACKER'));

        const { req: req5, res: res5, getResult: getResult5 } = createMockReqRes({ certificateId: testCertId });
        await verifyCertificate(req5, res5, (err) => { throw err; });
        const res5Data = getResult5().data;

        console.log(` ✅ Status Returned: ${res5Data.verificationStatus} (Expected: TAMPERED)`);
        if (res5Data.verificationStatus !== 'TAMPERED') throw new Error('Failed Test 5: Expected TAMPERED');

        // Test 6: Database Hash Mismatch -> HASH_MISMATCH
        console.log('\n[Test 6] Testing Database & Blockchain Hash Mismatch...');
        // Restore PDF file bytes to original matching hash, but corrupt MongoDB hash
        fs.writeFileSync(mockPdfPath, pdfContent);
        mongoCert.certificateHash = 'bad0000000000000000000000000000000000000000000000000000000000000';
        await mongoCert.save();

        const { req: req6, res: res6, getResult: getResult6 } = createMockReqRes({ certificateId: testCertId });
        await verifyCertificate(req6, res6, (err) => { throw err; });
        const res6Data = getResult6().data;

        console.log(` ✅ Status Returned: ${res6Data.verificationStatus} (Expected: HASH_MISMATCH)`);
        if (res6Data.verificationStatus !== 'HASH_MISMATCH') throw new Error('Failed Test 6: Expected HASH_MISMATCH');

        // Clean up test records
        await Certificate.deleteOne({ _id: mongoCert._id });
        await Application.deleteOne({ _id: dummyApp._id });
        if (fs.existsSync(mockPdfPath)) fs.unlinkSync(mockPdfPath);

        console.log('\n==================================================');
        console.log(' 🎉 ALL PUBLIC VERIFICATION TESTS PASSED!');
        console.log('==================================================');
        process.exit(0);
    } catch (error) {
        console.error('\n❌ Verification Suite Test Failed:', error);
        process.exit(1);
    }
}

runVerificationTests();
