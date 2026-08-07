const hre = require("hardhat");

async function main() {
  console.log("==================================================");
  console.log(" Starting Deployment: DisabilityCertificate");
  console.log("==================================================");

  const networkName = hre.network.name;
  const chainId = hre.network.config.chainId;
  console.log(`Network Target : ${networkName} (Chain ID: ${chainId})`);

  const [deployer] = await hre.ethers.getSigners();
  console.log(`Deployer Account: ${deployer.address}`);

  const balance = await hre.ethers.provider.getBalance(deployer.address);
  console.log(`Account Balance : ${hre.ethers.formatEther(balance)} POL`);

  console.log("Deploying contract to network...");
  const DisabilityCertificate = await hre.ethers.getContractFactory("DisabilityCertificate");
  const certificateContract = await DisabilityCertificate.deploy();

  await certificateContract.waitForDeployment();
  const contractAddress = await certificateContract.getAddress();

  console.log("--------------------------------------------------");
  console.log(" 🎉 DEPLOYMENT SUCCESSFUL");
  console.log(` Deployed Contract Address: ${contractAddress}`);
  console.log("--------------------------------------------------");

  return contractAddress;
}

main().catch((error) => {
  console.error("❌ Deployment failed:", error);
  process.exitCode = 1;
});
