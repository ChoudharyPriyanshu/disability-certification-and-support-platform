const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const crypto = require('crypto');
const blockchainService = require('../services/blockchainService');

async function runIntegrationTests() {
    console.log('==================================================');
    console.log(' SAKSHAM Backend Blockchain Integration Verification');
    console.log('==================================================');

    try {
        // 1. Verify Provider & Contract Initialization
        console.log('\n[Test 1] Testing Contract Connection to Polygon Amoy...');
        const { contract, wallet, contractAddress, rpcUrl } = await blockchainService.getContractInstance();
        console.log(` ✅ Connected to RPC Endpoint: ${rpcUrl}`);
        console.log(` ✅ Contract Address: ${contractAddress}`);
        console.log(` ✅ Server Wallet Address: ${wallet.address}`);

        // Role-based registry (current source) vs. legacy Ownable deployment
        try {
            const issuerRole = await contract.ISSUER_ROLE();
            const isIssuer = await contract.hasRole(issuerRole, wallet.address);
            console.log(` ✅ Server wallet holds ISSUER_ROLE: ${isIssuer}`);
            if (!isIssuer) throw new Error('Server wallet does not hold ISSUER_ROLE on this contract');
        } catch (roleErr) {
            if (/ISSUER_ROLE/.test(roleErr.message)) throw roleErr;
            const legacyOwner = await new (require('ethers').Contract)(contractAddress, ['function owner() view returns (address)'], wallet.provider).owner();
            console.log(` ℹ️ Legacy Ownable contract — owner: ${legacyOwner}`);
        }

        const totalCertificates = await contract.totalCertificates();
        console.log(` ✅ Total On-Chain Certificates: ${totalCertificates.toString()}`);

        // 2. SHA-256 PDF Hash Calculation Verification
        console.log('\n[Test 2] Verifying SHA-256 Hash Computation...');
        const mockPdfContent = Buffer.from('SAKSHAM-DISABILITY-CERTIFICATE-OFFICIAL-TEST-PDF-PAYLOAD');
        const calculatedHash = crypto.createHash('sha256').update(mockPdfContent).digest('hex');
        console.log(` ✅ Calculated PDF SHA-256 Hash: ${calculatedHash} (Length: ${calculatedHash.length})`);

        if (calculatedHash.length !== 64) {
            throw new Error('Calculated hash is not a valid 64-character SHA-256 hex string!');
        }

        // 3. Test On-Chain Certificate Issuance & Idempotency
        console.log('\n[Test 3] Testing On-Chain Certificate Issuance & Recovery...');
        const testCertId = `UDID-TEST-${Date.now()}`;
        const certData = {
            certificateId: testCertId,
            certificateHash: calculatedHash,
            authorityId: 'AUTH-TEST-ADMIN-01',
            doctorId: 'DOC-TEST-SPECIALIST-01',
            hospitalId: 'HOSP-AIIMS-TEST',
            disabilityCategory: 'Locomotor Disability',
            disabilityPercentage: 70,
            version: 1,
        };

        console.log(`Submitting issuance transaction for Certificate ID: ${testCertId}...`);
        const result = await blockchainService.issueCertificateOnChain(certData);

        console.log(' ✅ Issuance Result:');
        console.log(`    - Success           : ${result.success}`);
        console.log(`    - Recovered         : ${result.recovered}`);
        console.log(`    - Transaction Hash  : ${result.transactionHash}`);
        console.log(`    - Contract Address  : ${result.contractAddress}`);
        console.log(`    - Block Number      : ${result.blockNumber}`);
        console.log(`    - Network           : ${result.network}`);
        console.log(`    - Certificate Hash  : ${result.certificateHash}`);

        if (!result.success || !result.transactionHash) {
            throw new Error('On-chain issuance did not return transactionHash!');
        }

        // 4. Verify On-Chain Metadata Retrieval
        console.log('\n[Test 4] Verifying On-Chain Certificate Metadata Retrieval...');
        const onChainMetadata = await blockchainService.getCertificateFromChain(testCertId);
        console.log(' ✅ Fetched On-Chain Metadata:');
        console.log(`    - Certificate ID     : ${onChainMetadata.certificateId}`);
        console.log(`    - Certificate Hash   : ${onChainMetadata.certificateHash}`);
        console.log(`    - Authority ID       : ${onChainMetadata.authorityId}`);
        console.log(`    - Doctor ID          : ${onChainMetadata.doctorId}`);
        console.log(`    - Hospital ID        : ${onChainMetadata.hospitalId}`);
        console.log(`    - Disability Category: ${onChainMetadata.disabilityCategory}`);
        console.log(`    - Disability Pct (%) : ${onChainMetadata.disabilityPercentage}`);
        console.log(`    - Issue Timestamp    : ${onChainMetadata.issueTimestamp}`);
        console.log(`    - Status             : ${onChainMetadata.status}`);

        // Verify SHA-256 match
        if (onChainMetadata.certificateHash !== calculatedHash) {
            throw new Error(`Hash mismatch! Calculated: ${calculatedHash}, Stored on-chain: ${onChainMetadata.certificateHash}`);
        }
        console.log(' ✅ SHA-256 Hash Match Verified!');

        // 5. Test Idempotency & Failure Recovery (Issuing Same Certificate ID Again)
        console.log('\n[Test 5] Testing Idempotency (Issuing Same ID Again)...');
        const duplicateResult = await blockchainService.issueCertificateOnChain(certData);
        console.log(` ✅ Idempotent Recovery Result: Recovered = ${duplicateResult.recovered}`);

        if (!duplicateResult.recovered) {
            throw new Error('Idempotent issuance test failed: Did not recover existing record!');
        }

        console.log('\n==================================================');
        console.log(' 🎉 ALL BACKEND BLOCKCHAIN INTEGRATION TESTS PASSED!');
        console.log('==================================================');
        process.exit(0);
    } catch (error) {
        console.error('\n❌ Integration Test Failed:', error);
        process.exit(1);
    }
}

runIntegrationTests();
