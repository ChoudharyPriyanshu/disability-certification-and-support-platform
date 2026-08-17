# SAKSHAM Backend API & Blockchain Integration Engine

Express backend service powering application processing, certificate generation, static PDF downloads, and Polygon Amoy blockchain verification.

---

## 🔑 Key Features

1. **Polygon Amoy Integration**: Anchors non-sensitive certificate metadata on-chain via `ethers.js`.
2. **Zero PII Exposure**: Filters out all personal information from public verification responses.
3. **3-Way Hash Engine**: Validates `MongoDB hash === Blockchain hash === Fresh SHA-256(PDF)`.
4. **Idempotent Recovery**: Automatically recovers on-chain records if database saves fail post-issuance.
5. **On-Chain Revocation**: Supports admin revocation while preserving on-chain history.
6. **Path Traversal Security**: Strict path resolution boundary checks on PDF disk access.
7. **Rate Limiting**: Protects public verification endpoints against brute-force queries.

---

## 📡 Key Endpoints

| Method | Endpoint | Access | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/certificates/generate/:applicationId` | Admin | Issue certificate & register on Polygon Amoy |
| `PUT` | `/api/certificates/:id/revoke` | Admin | Revoke certificate on Polygon Amoy & DB |
| `GET` | `/api/certificates/my` | PwD User | Retrieve user certificates |
| `GET` | `/api/certificates/:id/download` | Authenticated | Download certificate PDF |
| `GET` | `/api/certificates/verify/:certificateNumber` | Public | Public verification engine |

---

## 🧪 Test Commands

```bash
# Run Milestone 5 Hardening & Security Suite
node test/milestone5Hardening.test.js

# Run Public Verification Engine Suite
node test/publicVerification.test.js

# Run Backend Blockchain Integration Suite
node test/blockchainIntegration.test.js
```
