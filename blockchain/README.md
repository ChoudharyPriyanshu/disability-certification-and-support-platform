# Disability Certification Platform - Blockchain Module

Smart contracts and deployment infrastructure for the **Disability Certification & Support Platform**, configured for the **Polygon Amoy Testnet**.

---

## 📁 Directory Structure

```text
blockchain/
├── contracts/
│   └── DisabilityCertificate.sol     # Solidity smart contract for certificate issuance & verification
├── scripts/
│   └── deploy.js                      # Deployment script using Hardhat & Ethers.js
├── test/
│   └── DisabilityCertificate.test.js  # Automated Unit Tests
├── ignition/
│   └── modules/
│       └── DisabilityCertificate.js  # Hardhat Ignition deployment module
├── cache/                             # Generated compilation cache
├── artifacts/                         # Compiled contract artifacts & ABIs
├── .env                               # Active environment file (RPC URL & Private Key)
├── .env.example                       # Template environment file
├── hardhat.config.js                  # Hardhat configuration (Polygon Amoy Testnet setup)
├── package.json                       # Dependencies & npm scripts
└── README.md                          # Documentation & deployment guide
```

---

## 🌐 Polygon Amoy Testnet Configuration

| Field | Value |
| :--- | :--- |
| **Network Name** | Polygon Amoy Testnet |
| **Chain ID** | `80002` |
| **Currency Symbol** | `MATIC` / `POL` |
| **Default RPC URL** | `https://rpc-amoy.polygon.technology/` |
| **Block Explorer** | `https://amoy.polygonscan.com/` |
| **Testnet Faucet** | [Polygon Faucet](https://faucet.polygon.technology/) |

---

## 🛠️ Quick Start & Installation

### 1. Navigate to the Blockchain directory

```bash
cd blockchain
```

### 2. Install Dependencies

```bash
npm install
```

---

## ⚙️ Environment Setup (`.env`)

Copy `.env.example` to `.env` if not already present:

```bash
cp .env.example .env
```

Configure the following variables in `.env`:

```env
POLYGON_AMOY_RPC_URL=https://rpc-amoy.polygon.technology/
PRIVATE_KEY=0xYOUR_POLYGON_AMOY_PRIVATE_KEY_HERE
POLYGONSCAN_API_KEY=YOUR_OPTIONAL_POLYGONSCAN_API_KEY
```

> ⚠️ **IMPORTANT**: Never commit your real wallet private key to GitHub or public version control.

---

## 🧪 Compilation & Testing

### Compile Smart Contracts

```bash
npm run compile
```
*(or `npx hardhat compile`)*

### Run Unit Tests

```bash
npm run test
```
*(or `npx hardhat test`)*

---

## 🚀 Deployment Instructions

### 1. Get Polygon Amoy Testnet Tokens (POL / MATIC)

Before deploying to Polygon Amoy Testnet, ensure your wallet address (corresponding to `PRIVATE_KEY` in `.env`) has testnet funds.
Obtain free testnet tokens from the official faucet:
- 🚰 **Faucet URL**: [https://faucet.polygon.technology/](https://faucet.polygon.technology/)

### 2. Deploy to Polygon Amoy Testnet

Run the deployment script:

```bash
npm run deploy:amoy
```
*(or `npx hardhat run scripts/deploy.js --network amoy`)*

#### Sample Output:

```text
==================================================
 Starting Deployment: DisabilityCertificate
==================================================
Network Target : amoy (Chain ID: 80002)
Deployer Account: 0x1111111111111111111111111111111111111111
Account Balance : 1.5 POL
Deploying contract to network...
--------------------------------------------------
 🎉 DEPLOYMENT SUCCESSFUL
 Deployed Contract Address: 0x1234567890abcdef1234567890abcdef12345678
--------------------------------------------------
```

### 3. Deploying using Hardhat Ignition (Alternative)

```bash
npm run ignition:amoy
```

---

## 🔍 Contract Verification on Polygonscan

To verify the contract source code on Polygonscan:

```bash
npx hardhat verify --network amoy DEPLOYED_CONTRACT_ADDRESS
```
