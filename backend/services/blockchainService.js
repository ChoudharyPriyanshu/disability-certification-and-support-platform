const { ethers } = require('ethers');
const path = require('path');
const fs = require('fs');

// Load contract ABI
let contractAbi;
try {
    const abiPath = path.join(__dirname, '..', 'config', 'SakshamCertificateRegistry.json');
    if (fs.existsSync(abiPath)) {
        const artifact = JSON.parse(fs.readFileSync(abiPath, 'utf8'));
        contractAbi = artifact.abi || artifact;
    } else {
        // Fallback to blockchain folder artifact
        const fallbackPath = path.join(
            __dirname,
            '..',
            '..',
            'blockchain',
            'artifacts',
            'contracts',
            'SakshamCertificateRegistry.sol',
            'SakshamCertificateRegistry.json'
        );
        const artifact = JSON.parse(fs.readFileSync(fallbackPath, 'utf8'));
        contractAbi = artifact.abi || artifact;
    }
} catch (error) {
    console.error('❌ Failed to load SakshamCertificateRegistry ABI:', error.message);
}

/**
 * Get Provider, Signer Wallet, and Contract Instance
 */
const getContractInstance = () => {
    const rpcUrl = process.env.RPC_URL || process.env.POLYGON_AMOY_RPC_URL || 'https://polygon-amoy.drpc.org';
    const privateKey = process.env.PRIVATE_KEY;
    const contractAddress = process.env.CONTRACT_ADDRESS;

    if (!rpcUrl) {
        throw new Error('RPC_URL environment variable is missing.');
    }
    if (!privateKey || !privateKey.startsWith('0x') || privateKey.length !== 66) {
        throw new Error('PRIVATE_KEY environment variable is missing or invalid.');
    }
    if (!contractAddress || !ethers.isAddress(contractAddress)) {
        throw new Error(`CONTRACT_ADDRESS environment variable is missing or invalid address: ${contractAddress}`);
    }

    const provider = new ethers.JsonRpcProvider(rpcUrl);
    const wallet = new ethers.Wallet(privateKey, provider);
    const contract = new ethers.Contract(contractAddress, contractAbi, wallet);

    return { provider, wallet, contract, contractAddress, rpcUrl };
};

/**
 * Validate RPC connectivity, Chain ID (80002 for Polygon Amoy), and contract deployment at startup
 */
const validateBlockchainConfig = async () => {
    try {
        const { provider, wallet, contractAddress } = getContractInstance();
        console.log('[BlockchainService] 🔍 Validating Polygon Amoy network & contract configuration...');

        const network = await provider.getNetwork();
        const chainId = Number(network.chainId);
        console.log(`[BlockchainService] Connected Network Chain ID: ${chainId} (${network.name})`);

        if (chainId !== 80002) {
            console.warn(`[BlockchainService] ⚠️ Warning: Connected Chain ID (${chainId}) is not Polygon Amoy (80002).`);
        }

        const code = await provider.getCode(contractAddress);
        if (code === '0x' || code === '0x0') {
            throw new Error(`No smart contract bytecode deployed at CONTRACT_ADDRESS ${contractAddress}`);
        }

        const balance = await provider.getBalance(wallet.address);
        console.log(`[BlockchainService] Wallet Address: ${wallet.address} | Balance: ${ethers.formatEther(balance)} MATIC`);
        console.log(`[BlockchainService] ✅ Smart Contract verified at: ${contractAddress}`);
        return { valid: true, chainId, contractAddress, walletAddress: wallet.address };
    } catch (error) {
        console.error('❌ [BlockchainService] Configuration validation failed:', error.message);
        return { valid: false, error: error.message };
    }
};

/**
 * Check if certificate exists on-chain
 * @param {string} certificateId Unique certificate identifier
 * @returns {Promise<boolean>}
 */
const checkCertificateExistsOnChain = async (certificateId) => {
    try {
        const { contract } = getContractInstance();
        const exists = await contract.certificateExists(certificateId);
        return Boolean(exists);
    } catch (error) {
        console.warn(`[BlockchainService] Error checking existence for ${certificateId}:`, error.message);
        return false;
    }
};

/**
 * Check if certificate is valid and active on-chain
 * @param {string} certificateId Unique certificate identifier
 * @returns {Promise<boolean>}
 */
const isCertificateValidOnChain = async (certificateId) => {
    try {
        const { contract } = getContractInstance();
        const isValid = await contract.isCertificateValid(certificateId);
        return Boolean(isValid);
    } catch (error) {
        console.warn(`[BlockchainService] Error checking validity for ${certificateId}:`, error.message);
        return false;
    }
};

/**
 * Retrieve stored certificate metadata from chain
 * @param {string} certificateId Unique certificate identifier
 * @returns {Promise<Object>}
 */
const getCertificateFromChain = async (certificateId) => {
    try {
        const { contract } = getContractInstance();
        const cert = await contract.getCertificate(certificateId);
        return {
            certificateId: cert.certificateId,
            certificateHash: cert.certificateHash,
            authorityId: cert.authorityId,
            doctorId: cert.doctorId,
            hospitalId: cert.hospitalId,
            disabilityCategory: cert.disabilityCategory,
            disabilityPercentage: Number(cert.disabilityPercentage),
            issueTimestamp: Number(cert.issueTimestamp),
            version: Number(cert.version),
            status: Number(cert.status) === 0 ? 'Active' : 'Revoked',
        };
    } catch (error) {
        console.error(`[BlockchainService] Failed to fetch certificate ${certificateId} from chain:`, error.message);
        throw error;
    }
};

/**
 * Safely fetch certificate verification details from blockchain
 * Distinguishes RPC/Network failures from contract revert/CertificateNotFound
 * @param {string} certificateId Unique certificate identifier
 * @returns {Promise<Object>} Verification state object { available, exists, data, error }
 */
const fetchCertificateVerificationFromChain = async (certificateId) => {
    try {
        const { contract } = getContractInstance();
        const exists = await contract.certificateExists(certificateId);
        if (!exists) {
            return {
                available: true,
                exists: false,
                data: null,
            };
        }

        const cert = await contract.getCertificate(certificateId);
        return {
            available: true,
            exists: true,
            data: {
                certificateId: cert.certificateId,
                certificateHash: cert.certificateHash,
                authorityId: cert.authorityId,
                doctorId: cert.doctorId,
                hospitalId: cert.hospitalId,
                disabilityCategory: cert.disabilityCategory,
                disabilityPercentage: Number(cert.disabilityPercentage),
                issueTimestamp: Number(cert.issueTimestamp),
                version: Number(cert.version),
                status: Number(cert.status) === 0 ? 'Active' : 'Revoked',
            },
        };
    } catch (error) {
        console.warn(`[BlockchainService] Blockchain query failed for ${certificateId}:`, error.message);
        return {
            available: false,
            exists: false,
            error: error.message,
            data: null,
        };
    }
};

/**
 * Check if the issuer wallet has sufficient native gas tokens (POL/MATIC) before submitting a transaction.
 * @returns {Promise<{sufficient: boolean, balanceEth: string, walletAddress: string}>}
 */
const checkWalletBalance = async () => {
    const { provider, wallet } = getContractInstance();
    const balance = await provider.getBalance(wallet.address);
    const feeData = await provider.getFeeData();
    const gasPrice = feeData.maxFeePerGas || feeData.gasPrice || ethers.parseUnits('30', 'gwei');
    // Estimate ~250,000 gas as a safe minimum buffer for issueCertificate
    const estimatedMinCost = gasPrice * 250000n;
    const balanceEth = ethers.formatEther(balance);

    if (balance === 0n || balance < estimatedMinCost) {
        const minEth = ethers.formatEther(estimatedMinCost);
        throw new Error(
            `Insufficient blockchain gas tokens in issuer wallet (${wallet.address}). ` +
            `Current balance: ${balanceEth} POL, minimum required: ~${minEth} POL. ` +
            `Please fund the wallet and try again.`
        );
    }

    return { sufficient: true, balanceEth, walletAddress: wallet.address };
};

/**
 * Issue certificate on Polygon Amoy blockchain
 * @param {Object} certData Non-sensitive certificate parameters
 * @returns {Promise<Object>} Transaction details & confirmation metrics
 */
const issueCertificateOnChain = async (certData) => {
    const {
        certificateId,
        certificateHash,
        authorityId,
        doctorId,
        hospitalId,
        disabilityCategory,
        disabilityPercentage,
        version = 1,
    } = certData;

    // Sanitize non-sensitive parameters
    const sanitizedId = String(certificateId || '').trim();
    const sanitizedHash = String(certificateHash || '').trim();
    const sanitizedAuthId = String(authorityId || 'AUTH-UNKNOWN').trim();
    const sanitizedDocId = String(doctorId || 'DOC-UNKNOWN').trim();
    const sanitizedHospId = String(hospitalId || 'HOSP-SAKSHAM').trim();
    const sanitizedCategory = String(disabilityCategory || 'General Disability').trim();
    const sanitizedPercentage = Math.min(100, Math.max(0, Number(disabilityPercentage) || 0));
    const sanitizedVersion = Math.max(1, Number(version) || 1);

    if (!sanitizedId || !sanitizedHash) {
        throw new Error('Invalid certificate parameters: certificateId and certificateHash are required.');
    }

    console.log(`[BlockchainService] Initiating on-chain issuance for Certificate ID: ${sanitizedId}`);

    // Idempotency & Failure Recovery Check: Check if already issued on-chain
    const alreadyExists = await checkCertificateExistsOnChain(sanitizedId);
    if (alreadyExists) {
        console.log(`[BlockchainService] Certificate ${sanitizedId} already exists on-chain. Recovering record...`);
        const onChainData = await getCertificateFromChain(sanitizedId);
        const { contractAddress } = getContractInstance();

        return {
            success: true,
            recovered: true,
            transactionHash: 'EXISTING_ON_CHAIN',
            contractAddress,
            blockNumber: 0,
            network: process.env.BLOCKCHAIN_NETWORK || 'polygon-amoy',
            certificateHash: onChainData.certificateHash,
            certificateVersion: onChainData.version,
        };
    }

    const { provider, contract, wallet, contractAddress } = getContractInstance();
    console.log(`[BlockchainService] Sender address: ${wallet.address} -> Target Contract: ${contractAddress}`);

    // Verify wallet has sufficient gas tokens before submitting
    const balance = await provider.getBalance(wallet.address);
    if (balance === 0n) {
        throw new Error(
            `Insufficient blockchain gas tokens in issuer wallet (${wallet.address}). Current balance: 0 POL. Please fund the wallet and try again.`
        );
    }

    // Submit transaction
    let tx;
    try {
        tx = await contract.issueCertificate(
            sanitizedId,
            sanitizedHash,
            sanitizedAuthId,
            sanitizedDocId,
            sanitizedHospId,
            sanitizedCategory,
            sanitizedPercentage,
            sanitizedVersion
        );
    } catch (txError) {
        const msg = txError?.shortMessage || txError?.message || '';
        if (txError?.code === 'INSUFFICIENT_FUNDS' || /insufficient funds/i.test(msg)) {
            throw new Error(
                `Insufficient blockchain gas tokens in issuer wallet (${wallet.address}) to pay for transaction gas. Please fund the wallet and try again.`
            );
        }
        throw txError;
    }

    console.log(`[BlockchainService] Transaction submitted! Hash: ${tx.hash}. Waiting for block confirmation...`);

    // Wait for confirmation (1 block)
    const receipt = await tx.wait(1);

    console.log(`[BlockchainService] 🎉 Transaction confirmed in block ${receipt.blockNumber}! Gas used: ${receipt.gasUsed.toString()}`);

    return {
        success: true,
        recovered: false,
        transactionHash: receipt.hash,
        contractAddress,
        blockNumber: receipt.blockNumber,
        network: process.env.BLOCKCHAIN_NETWORK || 'polygon-amoy',
        certificateHash: sanitizedHash,
        certificateVersion: sanitizedVersion,
    };
};

/**
 * Revoke certificate on-chain
 * @param {string} certificateId Unique certificate identifier
 * @returns {Promise<Object>} Transaction details & confirmation metrics
 */
const revokeCertificateOnChain = async (certificateId) => {
    const sanitizedId = String(certificateId || '').trim();
    if (!sanitizedId) {
        throw new Error('certificateId is required for revocation.');
    }

    console.log(`[BlockchainService] Initiating on-chain revocation for Certificate ID: ${sanitizedId}`);

    const { contract, contractAddress } = getContractInstance();

    // Check if certificate exists on-chain
    const exists = await contract.certificateExists(sanitizedId);
    if (!exists) {
        throw new Error(`Certificate ${sanitizedId} does not exist on-chain.`);
    }

    // Submit revocation transaction
    const tx = await contract.revokeCertificate(sanitizedId);
    console.log(`[BlockchainService] Revocation transaction submitted! Hash: ${tx.hash}. Waiting for block confirmation...`);

    const receipt = await tx.wait(1);
    console.log(`[BlockchainService] 🎉 Revocation transaction confirmed in block ${receipt.blockNumber}!`);

    return {
        success: true,
        transactionHash: receipt.hash,
        contractAddress,
        blockNumber: receipt.blockNumber,
        network: process.env.BLOCKCHAIN_NETWORK || 'polygon-amoy',
    };
};

module.exports = {
    getContractInstance,
    validateBlockchainConfig,
    checkWalletBalance,
    checkCertificateExistsOnChain,
    isCertificateValidOnChain,
    getCertificateFromChain,
    fetchCertificateVerificationFromChain,
    issueCertificateOnChain,
    revokeCertificateOnChain,
};
