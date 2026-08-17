# SAKSHAM Disability Certification & Support Platform

An end-to-end Disability Certification & Support Platform for Persons with Disabilities (PwD), featuring **Blockchain-Backed Certificate Registry & Verification** on the **Polygon Amoy Testnet**.

---

## 🏗️ Architecture Overview

SAKSHAM combines a MERN stack application with Polygon smart contracts to provide immutable, tamper-evident disability certificate verification without exposing Personally Identifiable Information (PII) on-chain.

```text
[ Applicant ] ---> Application Submission
                        |
[ Medical Officer ] ---> Disability Evaluation & Decision
                        |
[ Medical Authority ] ---> Final Approval ➔ Certificate Generation
                                                   |
                        +--------------------------+--------------------------+
                        |                                                     |
         [ Backend Express PDF Engine ]                           [ Blockchain Registry ]
       SHA-256(PDF) & Embed QR Code                       issueCertificate(Id, Hash, Meta...)
                        |                                                     |
                        v                                                     v
          Local / Cloud PDF Storage                            Polygon Amoy Smart Contract
       (/uploads/certificates/<UDID>.pdf)                 (0x4Bd779E3A1a607a031Bd1d8F158365453693021c)
                        |                                                     |
                        +--------------------------+--------------------------+
                                                   |
[ Public Verifier ] <--- Scans QR Code / UDID ➔ 3-Way Hash Verification (DB === Chain === PDF)
```

---

## 🔒 Security & Privacy Architecture

### Zero-PII On-Chain Rules
The smart contract (`SakshamCertificateRegistry.sol`) stores **ONLY** immutable, non-sensitive metadata:
- `certificateId` (Unique UDID identifier)
- `certificateHash` (SHA-256 hash of final PDF)
- `authorityId` (Medical Authority identifier)
- `doctorId` (Medical Officer identifier)
- `hospitalId` (Hospital / Center identifier)
- `disabilityCategory` (e.g. Visual Impairment)
- `disabilityPercentage` (0 - 100%)
- `issueTimestamp` (Block timestamp)
- `version` (Schema version number)
- `status` (`Active` / `Revoked`)

**EXCLUDED DATA (Never written to blockchain):**
- ❌ No Aadhaar numbers
- ❌ No applicant names
- ❌ No phone numbers, emails, or addresses
- ❌ No medical evaluation forms or clinical notes
- ❌ No uploaded document scans or PDF files

---

## 🌐 Polygon Amoy Network & Smart Contract Setup

- **Network Name**: Polygon Amoy Testnet
- **Chain ID**: `80002`
- **Smart Contract Address**: `0x4Bd779E3A1a607a031Bd1d8F158365453693021c`
- **Explorer**: [https://amoy.polygonscan.com/address/0x4Bd779E3A1a607a031Bd1d8F158365453693021c](https://amoy.polygonscan.com/address/0x4Bd779E3A1a607a031Bd1d8F158365453693021c)

---

## ⚙️ Environment Variables Reference

### Backend `.env` (`backend/.env`)
```env
PORT=5000
NODE_ENV=development

# MongoDB
MONGO_URI=mongodb://localhost:27017/disability-cert-platform

# JWT Configuration
JWT_SECRET=your_jwt_secret_key_here
JWT_EXPIRE=30d

# Frontend Application URLs
FRONTEND_URL=http://localhost:5173
FRONTEND_PUBLIC_URL=http://localhost:5173

# Polygon Amoy Integration
RPC_URL=https://polygon-amoy.g.alchemy.com/v2/YOUR_ALCHEMY_KEY
PRIVATE_KEY=YOUR_SERVER_WALLET_PRIVATE_KEY
CONTRACT_ADDRESS=0x4Bd779E3A1a607a031Bd1d8F158365453693021c
BLOCKCHAIN_NETWORK=polygon-amoy
```

---

## 🔄 Lifecycle, Failure & Recovery Matrix

| Scenario | System Behavior | Public Status |
| :--- | :--- | :--- |
| **New Certificate** | PDF generated ➔ SHA-256 hash computed ➔ Issued on Polygon Amoy ➔ Saved to MongoDB | `VERIFIED` |
| **Duplicate Generate Click** | Request lock prevents parallel calls; returns existing confirmed certificate without re-submitting transaction | `VERIFIED` |
| **Post-Issuance DB Fail** | Retry checks on-chain registry (`certificateExists`), recovers on-chain record without duplicate issuance | `VERIFIED` |
| **Certificate Revocation** | Admin calls `revokeCertificate` ➔ On-chain status set to `Revoked` ➔ DB status set to `revoked` | `REVOKED` |
| **PDF File Tampered** | Fresh SHA-256 hash of PDF on disk does not match on-chain hash | `TAMPERED` |
| **DB Hash Corrupted** | MongoDB `certificateHash` does not match on-chain hash | `HASH_MISMATCH` |
| **RPC / Network Down** | RPC query fails or times out; infrastructure error is never reported as tampered or invalid | `BLOCKCHAIN_UNAVAILABLE` |

---

## 🚀 Local Development Instructions

### 1. Backend Setup
```bash
cd backend
npm install
npm run dev
```

### 2. Frontend Setup
```bash
cd frontend
npm install
npm run dev
```

### 3. Run Test Suites
```bash
cd backend
node test/milestone5Hardening.test.js
node test/publicVerification.test.js
node test/blockchainIntegration.test.js
```

---

## 🛡️ Production Deployment Checklist

- [x] Verify `.env` is listed in `.gitignore` and `PRIVATE_KEY` is kept server-side.
- [x] Confirm Polygon Amoy Chain ID (`80002`) and smart contract bytecode verification on startup.
- [x] Apply rate limiting on public verification endpoints (`express-rate-limit`).
- [x] Enforce zero PII filtering in public verification responses.
- [x] Verify PDF file path traversal security (`path.resolve` boundary check).
- [x] Test end-to-end issuance, PDF download, QR scan, and revocation workflows.
