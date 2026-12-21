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
const { generateCertificate, revokeCertificate, verifyCertificate } = require('../controllers/certificateController');

const createMockReqRes = (params = {}, body = {}, user = {}) => {
    let responseData = null;
    let statusCode = 200;

    const req = {
        params,
        body,
        user: {
            _id: user._id || new mongoose.Types.ObjectId(),
            role: user.role || 'ADMIN',
            name: user.name || 'Medical Authority Admin',
            institution: user.institution || 'AIIMS Delhi',
        },
    };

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

async function runMilestone5HardeningTests() {
    console.log('================================================================');
    console.log(' SAKSHAM Milestone 5: Production Hardening & Security Test Suite');
    console.log('================================================================');

    try {
        // Connect to MongoDB
        if (mongoose.connection.readyState === 0) {
            await mongoose.connect(process.env.MONGO_URI);
            console.log(' ✅ Connected to MongoDB Test Cluster.');
        }

        // Test 1: Startup Validation & Polygon Amoy Chain ID (80002) Check
        console.log('\n[Test 1] Testing Startup Blockchain & Network Validation...');
        const configVal = await blockchainService.validateBlockchainConfig();
        console.log(` ✅ Chain ID: ${configVal.chainId} | Valid: ${configVal.valid} | Contract: ${configVal.contractAddress}`);
        if (!configVal.valid || configVal.chainId !== 80002) {
            throw new Error(`Failed Test 1: Chain ID (${configVal.chainId}) or contract validation failed.`);
        }

        // Setup Test User & Admin
        const dummyUser = await User.findOne({ role: 'PWD_USER' }) || await User.create({
            name: 'Hardening Applicant',
            email: `hardening-${Date.now()}@example.com`,
            password: 'Password123!',
            role: 'PWD_USER',
        });

        const dummyAdmin = await Admin.findOne() || await Admin.create({
            name: 'Medical Authority Admin',
            email: `admin-m5-${Date.now()}@example.com`,
            password: 'Password123!',
            designation: 'Medical Officer',
            institution: 'AIIMS Delhi',
        });

        const dummyApp = await Application.create({
            applicant: dummyUser._id,
            applicantName: 'Hardening Applicant',
            disabilityType: 'Visual',
            disabilityDescription: 'Hardening test case disability',
            status: 'APPROVED',
        });

        // Test 2: Successful Certificate Generation & Polygon Amoy Issuance
        console.log('\n[Test 2] Testing Certificate Generation & Polygon Amoy Issuance...');
        const { req: reqGen, res: resGen, getResult: getResultGen } = createMockReqRes(
            { applicationId: dummyApp._id.toString() },
            {},
            dummyAdmin
        );

        await generateCertificate(reqGen, resGen, (err) => { throw err; });
        const genRes = getResultGen();
        console.log(` ✅ HTTP Status: ${genRes.statusCode} (Expected 201)`);
        console.log(` ✅ Certificate ID: ${genRes.data.data.certificateNumber}`);
        console.log(` ✅ Transaction Hash: ${genRes.data.data.transactionHash}`);
        console.log(` ✅ Blockchain Status: ${genRes.data.data.blockchainStatus}`);

        if (genRes.statusCode !== 201 || genRes.data.data.blockchainStatus !== 'CONFIRMED') {
            throw new Error('Failed Test 2: Certificate generation or blockchain confirmation failed.');
        }

        const certId = genRes.data.data.certificateNumber;
        const mongoCertId = genRes.data.data._id;

        // Test 3: Idempotent Duplicate Request Handling
        console.log('\n[Test 3] Testing Idempotent Generation (Duplicate Request)...');
        const { req: reqDup, res: resDup, getResult: getResultDup } = createMockReqRes(
            { applicationId: dummyApp._id.toString() },
            {},
            dummyAdmin
        );

        await generateCertificate(reqDup, resDup, (err) => { throw err; });
        const dupRes = getResultDup();
        console.log(` ✅ HTTP Status: ${dupRes.statusCode} (Expected 400 - Already generated)`);
        if (dupRes.statusCode !== 400) {
            throw new Error('Failed Test 3: Duplicate generation should return HTTP 400.');
        }

        // Test 4: Public Verification of Active Certificate -> VERIFIED
        console.log('\n[Test 4] Testing Public Verification of Active Certificate...');
        const { req: reqVer, res: resVer, getResult: getResultVer } = createMockReqRes({ certificateId: certId });
        await verifyCertificate(reqVer, resVer, (err) => { throw err; });
        const verRes = getResultVer().data;
        console.log(` ✅ Status Returned: ${verRes.verificationStatus} (Expected: VERIFIED)`);
        if (verRes.verificationStatus !== 'VERIFIED') {
            throw new Error('Failed Test 4: Expected VERIFIED status.');
        }

        // Test 5: Zero PII Exposure Audit
        console.log('\n[Test 5] Auditing Public Response for Zero PII Exposure...');
        const piiFields = ['applicantName', 'holderName', 'email', 'address', 'aadhaar', 'user', 'application', '_id'];
        for (const key of piiFields) {
            if (verRes[key] !== undefined) {
                throw new Error(`SECURITY ALERT: Public verification response exposed PII field '${key}'!`);
            }
        }
        // The only holder identifier allowed is a MASKED name (B-1), never the real one
        if (verRes.holderNameMasked && verRes.holderNameMasked === dummyApp.applicantName) {
            throw new Error('SECURITY ALERT: holderNameMasked exposes the unmasked applicant name!');
        }
        console.log(` ✅ Zero PII Audit Passed cleanly! (masked holder: ${verRes.holderNameMasked})`);

        // Test 6: Certificate Revocation Lifecycle -> REVOKED
        console.log('\n[Test 6] Testing On-Chain Certificate Revocation Lifecycle...');
        const { req: reqRev, res: resRev, getResult: getResultRev } = createMockReqRes(
            { id: mongoCertId.toString() },
            { reason: 'Integration test revocation' },
            dummyAdmin
        );

        await revokeCertificate(reqRev, resRev, (err) => { throw err; });
        const revRes = getResultRev();
        console.log(` ✅ HTTP Status: ${revRes.statusCode} (Expected 200)`);
        console.log(` ✅ Revocation Tx Hash: ${revRes.data.data.transactionHash}`);

        if (revRes.statusCode !== 200 || revRes.data.data.status !== 'revoked') {
            throw new Error('Failed Test 6: Revocation failed.');
        }

        // Verify Public Verification Engine returns REVOKED
        const { req: reqVerRev, res: resVerRev, getResult: getResultVerRev } = createMockReqRes({ certificateId: certId });
        await verifyCertificate(reqVerRev, resVerRev, (err) => { throw err; });
        const verRevRes = getResultVerRev().data;
        console.log(` ✅ Public Verification Post-Revocation: ${verRevRes.verificationStatus} (Expected: REVOKED)`);
        if (verRevRes.verificationStatus !== 'REVOKED') {
            throw new Error('Failed Test 6: Public status post-revocation should be REVOKED.');
        }

        // Cleanup test application & certificate
        await Certificate.deleteOne({ _id: mongoCertId });
        await Application.deleteOne({ _id: dummyApp._id });

        console.log('\n================================================================');
        console.log(' 🎉 ALL MILESTONE 5 PRODUCTION HARDENING TESTS PASSED!');
        console.log('================================================================');
        process.exit(0);
    } catch (error) {
        console.error('\n❌ Milestone 5 Hardening Test Failed:', error);
        process.exit(1);
    }
}

runMilestone5HardeningTests();
