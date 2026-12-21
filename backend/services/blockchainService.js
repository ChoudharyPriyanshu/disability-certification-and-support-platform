const { ethers } = require('ethers');
const path = require('path');
const fs = require('fs');

// ───────────────────────────── ABI ─────────────────────────────
let contractAbi;
try {
    const abiPath = path.join(__dirname, '..', 'config', 'SakshamCertificateRegistry.json');
    if (fs.existsSync(abiPath)) {
        const artifact = JSON.parse(fs.readFileSync(abiPath, 'utf8'));
        contractAbi = artifact.abi || artifact;
    } else {
        // Fallback to blockchain folder artifact
        const fallbackPath = path.join(
            __dirname, '..', '..', 'blockchain', 'artifacts', 'contracts',
            'SakshamCertificateRegistry.sol', 'SakshamCertificateRegistry.json'
        );
        const artifact = JSON.parse(fs.readFileSync(fallbackPath, 'utf8'));
        contractAbi = artifact.abi || artifact;
    }
} catch (error) {
    console.error('❌ Failed to load SakshamCertificateRegistry ABI:', error.message);
}

// ───────────────────────── Configuration ─────────────────────────
const getRpcUrl = () => process.env.RPC_URL || process.env.POLYGON_AMOY_RPC_URL || 'https://polygon-amoy.drpc.org';
const getNetworkLabel = () => process.env.BLOCKCHAIN_NETWORK || 'polygon-amoy';
const TX_CONFIRMATION_TIMEOUT_MS = Number(process.env.TX_CONFIRMATION_TIMEOUT_MS) || 180000;

const getDefaultContractAddress = () => {
    const contractAddress = process.env.CONTRACT_ADDRESS;
    if (!contractAddress || !ethers.isAddress(contractAddress)) {
        throw new Error(`CONTRACT_ADDRESS environment variable is missing or invalid address: ${contractAddress}`);
    }
    return contractAddress;
};

let providerSingleton = null;
const getProvider = () => {
    if (!providerSingleton) {
        providerSingleton = new ethers.JsonRpcProvider(getRpcUrl());
    }
    return providerSingleton;
};

/**
 * Read-only contract instance. Needs NO private key — verification keeps working
 * even if the issuer key is unavailable. `address` lets callers read the contract
 * a given certificate was actually issued on (certificates store contractAddress).
 */
const getReadContract = (address) => {
    const target = address && ethers.isAddress(address) ? address : getDefaultContractAddress();
    return new ethers.Contract(target, contractAbi, getProvider());
};

// ───────────────────── Issuer signer (key management) ─────────────────────
/**
 * The issuer key is loaded ONCE, from the most secure source configured:
 *   1. ISSUER_KEYSTORE_PATH  — encrypted JSON keystore (geth/ethers format), with the
 *      password from ISSUER_KEYSTORE_PASSWORD_FILE (preferred) or ISSUER_KEYSTORE_PASSWORD
 *   2. PRIVATE_KEY_FILE      — file containing the hex key (e.g. Docker/Kubernetes secret mount)
 *   3. PRIVATE_KEY           — plain env var (development fallback; warned against in production)
 * The signer is wrapped in a NonceManager so sequential transactions get correct nonces.
 */
let signerPromise = null;

const readSecretFile = (filePath, label) => {
    if (!fs.existsSync(filePath)) {
        throw new Error(`${label} file not found at ${filePath}`);
    }
    return fs.readFileSync(filePath, 'utf8').trim();
};

const loadIssuerWallet = async () => {
    const provider = getProvider();

    if (process.env.ISSUER_KEYSTORE_PATH) {
        const json = readSecretFile(process.env.ISSUER_KEYSTORE_PATH, 'ISSUER_KEYSTORE_PATH');
        const password = process.env.ISSUER_KEYSTORE_PASSWORD_FILE
            ? readSecretFile(process.env.ISSUER_KEYSTORE_PASSWORD_FILE, 'ISSUER_KEYSTORE_PASSWORD_FILE')
            : process.env.ISSUER_KEYSTORE_PASSWORD;
        if (!password) {
            throw new Error('ISSUER_KEYSTORE_PATH is set but no keystore password was provided (ISSUER_KEYSTORE_PASSWORD_FILE or ISSUER_KEYSTORE_PASSWORD).');
        }
        const wallet = await ethers.Wallet.fromEncryptedJson(json, password);
        return { wallet: wallet.connect(provider), keySource: 'encrypted keystore' };
    }

    let privateKey;
    let keySource;
    if (process.env.PRIVATE_KEY_FILE) {
        privateKey = readSecretFile(process.env.PRIVATE_KEY_FILE, 'PRIVATE_KEY_FILE');
        keySource = 'secret file';
    } else {
        privateKey = process.env.PRIVATE_KEY;
        keySource = 'PRIVATE_KEY env var';
        if (process.env.NODE_ENV === 'production') {
            console.warn('⚠️ [BlockchainService] Issuer key loaded from a plain PRIVATE_KEY env var in production. Use ISSUER_KEYSTORE_PATH or PRIVATE_KEY_FILE instead.');
        }
    }

    if (!privateKey || !privateKey.startsWith('0x') || privateKey.length !== 66) {
        throw new Error('Issuer private key is missing or invalid (expected 0x-prefixed 64 hex chars). Configure ISSUER_KEYSTORE_PATH, PRIVATE_KEY_FILE or PRIVATE_KEY.');
    }
    return { wallet: new ethers.Wallet(privateKey, provider), keySource };
};

const getIssuerSigner = async () => {
    if (!signerPromise) {
        signerPromise = loadIssuerWallet()
            .then(({ wallet, keySource }) => ({
                wallet,
                keySource,
                signer: new ethers.NonceManager(wallet),
            }))
            .catch((err) => {
                signerPromise = null; // allow a retry after configuration is fixed
                throw err;
            });
    }
    return signerPromise;
};

const getWriteContract = async (address) => {
    const { signer } = await getIssuerSigner();
    const target = address && ethers.isAddress(address) ? address : getDefaultContractAddress();
    return new ethers.Contract(target, contractAbi, signer);
};

/**
 * Backwards-compatible helper (used by integration tests). Now async.
 */
const getContractInstance = async () => {
    const { wallet, signer } = await getIssuerSigner();
    const contractAddress = getDefaultContractAddress();
    const contract = new ethers.Contract(contractAddress, contractAbi, signer);
    return { provider: getProvider(), wallet, contract, contractAddress, rpcUrl: getRpcUrl() };
};

// ───────────────────── Serialised write queue (nonce safety) ─────────────────────
/**
 * All state-changing transactions from the single issuer wallet go through this
 * queue, so two concurrent requests never race for the same nonce. Only the
 * "build + sign + broadcast" step is serialised; waiting for confirmation is not.
 * NOTE: this protects one backend process. Running several backend instances that
 * share one issuer wallet needs an external queue (e.g. BullMQ/Redis) instead.
 */
let writeQueue = Promise.resolve();
const withWriteLock = (fn) => {
    const run = writeQueue.then(fn, fn);
    writeQueue = run.catch(() => {});
    return run;
};

const isInsufficientFunds = (err) => {
    const msg = err?.shortMessage || err?.message || '';
    return err?.code === 'INSUFFICIENT_FUNDS' || /insufficient funds/i.test(msg);
};

// ───────────────────────────── Validation ─────────────────────────────
/**
 * Validate RPC connectivity, Chain ID (80002 for Polygon Amoy), contract deployment
 * and issuer key at startup. Never throws — returns { valid, ... }.
 */
const validateBlockchainConfig = async () => {
    try {
        const provider = getProvider();
        const contractAddress = getDefaultContractAddress();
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

        const { wallet, keySource } = await getIssuerSigner();
        const balance = await provider.getBalance(wallet.address);
        console.log(`[BlockchainService] Issuer Wallet: ${wallet.address} (key from ${keySource}) | Balance: ${ethers.formatEther(balance)} POL`);
        console.log(`[BlockchainService] ✅ Smart Contract verified at: ${contractAddress}`);
        return { valid: true, chainId, contractAddress, walletAddress: wallet.address };
    } catch (error) {
        console.error('❌ [BlockchainService] Configuration validation failed:', error.message);
        return { valid: false, error: error.message };
    }
};

// ───────────────────────────── Reads ─────────────────────────────
const mapOnChainCertificate = (cert) => ({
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
});

/**
 * Fetch a certificate's on-chain state, distinguishing "RPC unavailable" from
 * "does not exist". Never throws.
 * @returns {Promise<{available: boolean, exists: boolean, data: Object|null, error?: string}>}
 */
const getOnChainState = async (certificateId, contractAddress) => {
    try {
        const contract = getReadContract(contractAddress);
        const exists = await contract.certificateExists(certificateId);
        if (!exists) {
            return { available: true, exists: false, data: null };
        }
        const cert = await contract.getCertificate(certificateId);
        return { available: true, exists: true, data: mapOnChainCertificate(cert) };
    } catch (error) {
        console.warn(`[BlockchainService] Blockchain query failed for ${certificateId}:`, error.message);
        return { available: false, exists: false, data: null, error: error.message };
    }
};

// Kept for backwards compatibility with existing callers/tests.
const fetchCertificateVerificationFromChain = getOnChainState;

/**
 * @returns {Promise<boolean>} true/false; THROWS if the chain cannot be queried,
 * so an outage is never mistaken for "not on chain".
 */
const checkCertificateExistsOnChain = async (certificateId, contractAddress) => {
    const state = await getOnChainState(certificateId, contractAddress);
    if (!state.available) {
        throw new Error(`Blockchain unavailable while checking ${certificateId}: ${state.error}`);
    }
    return state.exists;
};

const isCertificateValidOnChain = async (certificateId, contractAddress) => {
    const contract = getReadContract(contractAddress);
    return Boolean(await contract.isCertificateValid(certificateId));
};

const getCertificateFromChain = async (certificateId, contractAddress) => {
    const contract = getReadContract(contractAddress);
    return mapOnChainCertificate(await contract.getCertificate(certificateId));
};

/**
 * Look up a previously broadcast transaction.
 * @returns {Promise<'CONFIRMED'|'REVERTED'|'PENDING'|'NOT_FOUND'>}
 */
const getTransactionState = async (txHash) => {
    if (!txHash || !/^0x[0-9a-fA-F]{64}$/.test(txHash)) return 'NOT_FOUND';
    const provider = getProvider();
    const receipt = await provider.getTransactionReceipt(txHash);
    if (receipt) return receipt.status === 1 ? 'CONFIRMED' : 'REVERTED';
    const tx = await provider.getTransaction(txHash);
    return tx ? 'PENDING' : 'NOT_FOUND';
};

// ───────────────────────────── Writes ─────────────────────────────
/**
 * Check the issuer wallet has enough native gas tokens before submitting.
 */
const checkWalletBalance = async () => {
    const provider = getProvider();
    const { wallet } = await getIssuerSigner();
    const balance = await provider.getBalance(wallet.address);
    const feeData = await provider.getFeeData();
    const gasPrice = feeData.maxFeePerGas || feeData.gasPrice || ethers.parseUnits('30', 'gwei');
    // ~250,000 gas is a safe minimum buffer for issueCertificate
    const estimatedMinCost = gasPrice * 250000n;
    const balanceEth = ethers.formatEther(balance);

    if (balance === 0n || balance < estimatedMinCost) {
        throw new Error(
            `Insufficient blockchain gas tokens in issuer wallet (${wallet.address}). ` +
            `Current balance: ${balanceEth} POL, minimum required: ~${ethers.formatEther(estimatedMinCost)} POL. ` +
            'Please fund the wallet and try again.'
        );
    }
    return { sufficient: true, balanceEth, walletAddress: wallet.address };
};

const waitForReceipt = async (txHash) => {
    const receipt = await getProvider().waitForTransaction(txHash, 1, TX_CONFIRMATION_TIMEOUT_MS);
    if (!receipt) {
        const err = new Error(`Transaction ${txHash} not confirmed within ${TX_CONFIRMATION_TIMEOUT_MS / 1000}s. It may still confirm; retry later.`);
        err.code = 'TX_PENDING';
        throw err;
    }
    if (receipt.status !== 1) {
        const err = new Error(`Transaction ${txHash} reverted on-chain.`);
        err.code = 'TX_REVERTED';
        throw err;
    }
    return receipt;
};

/**
 * Issue certificate on-chain.
 * @param {Object} certData  Non-sensitive certificate parameters
 * @param {Object} [hooks]
 * @param {(txHash: string) => Promise<void>} [hooks.onSubmitted]  Called right after the
 *        transaction is broadcast — lets the caller persist the tx hash BEFORE waiting,
 *        so a crash or DB failure afterwards can be recovered.
 */
const issueCertificateOnChain = async (certData, hooks = {}) => {
    const {
        certificateId, certificateHash, authorityId, doctorId, hospitalId,
        disabilityCategory, disabilityPercentage, version = 1,
    } = certData;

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

    const contractAddress = getDefaultContractAddress();
    console.log(`[BlockchainService] Initiating on-chain issuance for Certificate ID: ${sanitizedId}`);

    // Idempotency: throws if the chain is unreachable (never treats an outage as "absent")
    if (await checkCertificateExistsOnChain(sanitizedId, contractAddress)) {
        console.log(`[BlockchainService] Certificate ${sanitizedId} already exists on-chain. Recovering record...`);
        const onChainData = await getCertificateFromChain(sanitizedId, contractAddress);
        return {
            success: true,
            recovered: true,
            transactionHash: null,
            contractAddress,
            blockNumber: null,
            network: getNetworkLabel(),
            certificateHash: onChainData.certificateHash,
            certificateVersion: onChainData.version,
        };
    }

    const { signer, wallet } = await getIssuerSigner();
    const contract = await getWriteContract(contractAddress);

    // Serialise nonce allocation + broadcast across concurrent requests
    const tx = await withWriteLock(async () => {
        try {
            return await contract.issueCertificate(
                sanitizedId, sanitizedHash, sanitizedAuthId, sanitizedDocId, sanitizedHospId,
                sanitizedCategory, sanitizedPercentage, sanitizedVersion
            );
        } catch (txError) {
            signer.reset(); // resync nonce after a failed send
            if (isInsufficientFunds(txError)) {
                throw new Error(`Insufficient blockchain gas tokens in issuer wallet (${wallet.address}) to pay for transaction gas. Please fund the wallet and try again.`);
            }
            throw txError;
        }
    });

    console.log(`[BlockchainService] Transaction submitted! Hash: ${tx.hash}. Waiting for block confirmation...`);
    if (hooks.onSubmitted) {
        await hooks.onSubmitted(tx.hash);
    }

    const receipt = await waitForReceipt(tx.hash);
    console.log(`[BlockchainService] 🎉 Transaction confirmed in block ${receipt.blockNumber}! Gas used: ${receipt.gasUsed.toString()}`);

    return {
        success: true,
        recovered: false,
        transactionHash: receipt.hash,
        contractAddress,
        blockNumber: receipt.blockNumber,
        network: getNetworkLabel(),
        certificateHash: sanitizedHash,
        certificateVersion: sanitizedVersion,
    };
};

/**
 * Revoke certificate on-chain, on the contract it was issued on.
 */
const revokeCertificateOnChain = async (certificateId, contractAddress) => {
    const sanitizedId = String(certificateId || '').trim();
    if (!sanitizedId) {
        throw new Error('certificateId is required for revocation.');
    }

    const target = contractAddress && ethers.isAddress(contractAddress) ? contractAddress : getDefaultContractAddress();
    console.log(`[BlockchainService] Initiating on-chain revocation for Certificate ID: ${sanitizedId} on ${target}`);

    if (!(await checkCertificateExistsOnChain(sanitizedId, target))) {
        throw new Error(`Certificate ${sanitizedId} does not exist on-chain.`);
    }

    const { signer } = await getIssuerSigner();
    const contract = await getWriteContract(target);

    const tx = await withWriteLock(async () => {
        try {
            return await contract.revokeCertificate(sanitizedId);
        } catch (err) {
            signer.reset();
            throw err;
        }
    });
    console.log(`[BlockchainService] Revocation transaction submitted! Hash: ${tx.hash}. Waiting for block confirmation...`);

    const receipt = await waitForReceipt(tx.hash);
    console.log(`[BlockchainService] 🎉 Revocation transaction confirmed in block ${receipt.blockNumber}!`);

    return {
        success: true,
        transactionHash: receipt.hash,
        contractAddress: target,
        blockNumber: receipt.blockNumber,
        network: getNetworkLabel(),
    };
};

/**
 * B-14 / O-3: lightweight health probe for /api/health and the admin banner.
 * Never throws. `lowBalance` is true when the wallet covers fewer than
 * LOW_BALANCE_ISSUANCES issuances at the current gas price.
 */
const LOW_BALANCE_ISSUANCES = parseInt(process.env.LOW_BALANCE_ISSUANCES || '20', 10);
const getHealth = async () => {
    const withTimeout = (p, ms) => Promise.race([
        p,
        new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), ms)),
    ]);
    try {
        const provider = getProvider();
        const [blockNumber, feeData] = await withTimeout(Promise.all([provider.getBlockNumber(), provider.getFeeData()]), 5000);
        let wallet = null;
        let balance = null;
        try {
            ({ wallet } = await getIssuerSigner());
            balance = await withTimeout(provider.getBalance(wallet.address), 5000);
        } catch (err) {
            return { status: 'degraded', reachable: true, blockNumber, error: `Issuer wallet unavailable: ${err.message}` };
        }
        const gasPrice = feeData.maxFeePerGas || feeData.gasPrice || ethers.parseUnits('30', 'gwei');
        const perIssuance = gasPrice * 250000n;
        const issuancesLeft = perIssuance > 0n ? Number(balance / perIssuance) : null;
        const lowBalance = issuancesLeft !== null && issuancesLeft < LOW_BALANCE_ISSUANCES;
        return {
            status: lowBalance ? 'degraded' : 'ok',
            reachable: true,
            network: getNetworkLabel(),
            blockNumber,
            walletAddress: wallet.address,
            balance: ethers.formatEther(balance),
            issuancesLeft,
            lowBalance,
        };
    } catch (err) {
        return { status: 'down', reachable: false, error: err.message };
    }
};

module.exports = {
    getHealth,
    getProvider,
    getReadContract,
    getContractInstance,
    getIssuerSigner,
    validateBlockchainConfig,
    checkWalletBalance,
    getOnChainState,
    fetchCertificateVerificationFromChain,
    checkCertificateExistsOnChain,
    isCertificateValidOnChain,
    getCertificateFromChain,
    getTransactionState,
    issueCertificateOnChain,
    revokeCertificateOnChain,
    getNetworkLabel,
};
