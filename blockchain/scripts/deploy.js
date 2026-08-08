const hre = require("hardhat");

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

  console.log("Deploying SakshamCertificateRegistry contract...");
  const SakshamCertificateRegistry = await hre.ethers.getContractFactory("SakshamCertificateRegistry");
  const contract = await SakshamCertificateRegistry.deploy();

  await contract.waitForDeployment();
  const contractAddress = await contract.getAddress();

  console.log("--------------------------------------------------");
  console.log(" 🎉 DEPLOYMENT SUCCESSFUL");
  console.log(` Contract Address: ${contractAddress}`);
  console.log("--------------------------------------------------");

  return contractAddress;
}

main().catch((error) => {
  console.error("❌ Deployment failed:", error);
  process.exitCode = 1;
});
