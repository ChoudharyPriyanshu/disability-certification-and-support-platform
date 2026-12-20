const hre = require("hardhat");

/**
 * Deploy SakshamCertificateRegistry with separated roles.
 *
 *   REGISTRY_ADMIN_ADDRESS  — gets DEFAULT_ADMIN_ROLE. Use a cold wallet or a multisig (e.g. Safe).
 *   ISSUER_ADDRESS          — gets ISSUER_ROLE. The backend's hot wallet (its PRIVATE_KEY / keystore).
 *
 * Both default to the deployer for local testing only.
 */
async function main() {
  console.log("==================================================");
  console.log(" Starting Deployment: SakshamCertificateRegistry");
  console.log("==================================================");

  const networkName = hre.network.name;
  const chainId = hre.network.config.chainId;
  console.log(`Network Target : ${networkName} (Chain ID: ${chainId})`);

  const [deployer] = await hre.ethers.getSigners();
  console.log(`Deployer Account: ${deployer.address}`);

  const balance = await hre.ethers.provider.getBalance(deployer.address);
  console.log(`Account Balance : ${hre.ethers.formatEther(balance)} POL/ETH`);

  const admin = process.env.REGISTRY_ADMIN_ADDRESS || deployer.address;
  const issuer = process.env.ISSUER_ADDRESS || deployer.address;

  for (const [label, addr] of [["REGISTRY_ADMIN_ADDRESS", admin], ["ISSUER_ADDRESS", issuer]]) {
    if (!hre.ethers.isAddress(addr)) {
      throw new Error(`${label} is not a valid address: ${addr}`);
    }
  }

  const isLocal = ["hardhat", "localhost"].includes(networkName);
  if (!isLocal && admin.toLowerCase() === issuer.toLowerCase()) {
    console.warn("⚠️  Admin and issuer are the SAME account. If the backend key leaks, nobody can revoke its access.");
    console.warn("    Set REGISTRY_ADMIN_ADDRESS to a cold wallet / multisig for a real deployment.");
  }

  console.log(`Admin  (DEFAULT_ADMIN_ROLE): ${admin}`);
  console.log(`Issuer (ISSUER_ROLE)       : ${issuer}`);

  console.log("Deploying SakshamCertificateRegistry contract...");
  const SakshamCertificateRegistry = await hre.ethers.getContractFactory("SakshamCertificateRegistry");
  const contract = await SakshamCertificateRegistry.deploy(admin, issuer);

  await contract.waitForDeployment();
  const contractAddress = await contract.getAddress();

  console.log("--------------------------------------------------");
  console.log(" 🎉 DEPLOYMENT SUCCESSFUL");
  console.log(` Contract Address: ${contractAddress}`);
  console.log(" Next: set CONTRACT_ADDRESS in backend/.env and copy the ABI to backend/config/.");
  console.log("--------------------------------------------------");

  return contractAddress;
}

main().catch((error) => {
  console.error("❌ Deployment failed:", error);
  process.exitCode = 1;
});
