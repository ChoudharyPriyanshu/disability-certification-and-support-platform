const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("DisabilityCertificate Smart Contract", function () {
  let contract;
  let owner;
  let addr1;
  let addr2;

  beforeEach(async function () {
    [owner, addr1, addr2] = await ethers.getSigners();
    const DisabilityCertificate = await ethers.getContractFactory("DisabilityCertificate");
    contract = await DisabilityCertificate.deploy();
    await contract.waitForDeployment();
  });

  describe("Deployment & Ownership", function () {
    it("Should set the correct owner upon deployment", async function () {
      expect(await contract.owner()).to.equal(owner.address);
    });

    it("Should start with 0 total certificates", async function () {
      expect(await contract.totalCertificates()).to.equal(0);
    });
  });

  describe("Certificate Issuance", function () {
    it("Should allow the owner to issue a certificate", async function () {
      const certNum = "UDID-2026-98765";
      const certHash = "0xa1b2c3d4e5f678901234567890abcdef1234567890abcdef1234567890abcdef";
      const disType = "Locomotor Disability";
      const disPct = 60;

      await expect(contract.issueCertificate(certNum, certHash, disType, disPct))
        .to.emit(contract, "CertificateIssued");

      expect(await contract.totalCertificates()).to.equal(1);
      expect(await contract.isCertificateValid(certNum)).to.be.true;
    });

    it("Should accurately retrieve stored certificate details", async function () {
      const certNum = "UDID-2026-11223";
      const certHash = "0x9876543210fedcba9876543210fedcba9876543210fedcba9876543210fedcba";
      const disType = "Visual Impairment";
      const disPct = 75;

      await contract.issueCertificate(certNum, certHash, disType, disPct);

      const cert = await contract.verifyCertificate(certNum);
      expect(cert.certificateNumber).to.equal(certNum);
      expect(cert.certificateHash).to.equal(certHash);
      expect(cert.disabilityType).to.equal(disType);
      expect(cert.disabilityPercentage).to.equal(75);
      expect(cert.isValid).to.be.true;
    });

    it("Should fail if a non-owner attempts to issue a certificate", async function () {
      await expect(
        contract.connect(addr1).issueCertificate("UDID-BAD", "0x123", "Hearing Impairment", 40)
      ).to.be.revertedWithCustomError(contract, "OwnableUnauthorizedAccount");
    });

    it("Should prevent duplicate certificate numbers", async function () {
      const certNum = "UDID-DUP-1";
      await contract.issueCertificate(certNum, "0x123", "Mental Health", 50);

      await expect(
        contract.issueCertificate(certNum, "0x456", "Mental Health", 50)
      ).to.be.revertedWith("Certificate already issued");
    });
  });

  describe("Certificate Revocation", function () {
    it("Should allow owner to revoke an issued certificate", async function () {
      const certNum = "UDID-REVOKE-1";
      await contract.issueCertificate(certNum, "0xHASH", "Locomotor", 50);

      await expect(contract.revokeCertificate(certNum))
        .to.emit(contract, "CertificateRevoked");

      expect(await contract.isCertificateValid(certNum)).to.be.false;
    });

    it("Should fail when revoking non-existent certificate", async function () {
      await expect(contract.revokeCertificate("UDID-DOES-NOT-EXIST"))
        .to.be.revertedWith("Certificate does not exist");
    });
  });
});
