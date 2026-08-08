const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("SakshamCertificateRegistry Smart Contract", function () {
  let contract;
  let owner;
  let authority;
  let doctor;
  let unauthorizedUser;

  // Sample valid certificate payload
  const validCert = {
    id: "UDID-2026-88776655",
    hash: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    authorityId: "AUTH-DELHI-01",
    doctorId: "DOC-9948",
    hospitalId: "HOSP-AIIMS-DELHI",
    category: "Locomotor Disability",
    percentage: 65,
    version: 1,
  };

  beforeEach(async function () {
    [owner, authority, doctor, unauthorizedUser] = await ethers.getSigners();
    const SakshamCertificateRegistry = await ethers.getContractFactory("SakshamCertificateRegistry");
    contract = await SakshamCertificateRegistry.deploy();
    await contract.waitForDeployment();
  });

  describe("1. Deployment & Initial State", function () {
    it("Should deploy successfully and set the correct owner", async function () {
      expect(await contract.getAddress()).to.be.properAddress;
      expect(await contract.owner()).to.equal(owner.address);
    });

    it("Should initialize with zero total certificates", async function () {
      expect(await contract.totalCertificates()).to.equal(0);
    });
  });

  describe("2. Certificate Issuance", function () {
    it("Should allow contract owner to issue a valid certificate", async function () {
      const tx = await contract.issueCertificate(
        validCert.id,
        validCert.hash,
        validCert.authorityId,
        validCert.doctorId,
        validCert.hospitalId,
        validCert.category,
        validCert.percentage,
        validCert.version
      );

      const receipt = await tx.wait();
      expect(await contract.totalCertificates()).to.equal(1);
      expect(await contract.certificateExists(validCert.id)).to.be.true;
      expect(await contract.isCertificateValid(validCert.id)).to.be.true;
    });

    it("Should emit CertificateIssued event upon issuance", async function () {
      await expect(
        contract.issueCertificate(
          validCert.id,
          validCert.hash,
          validCert.authorityId,
          validCert.doctorId,
          validCert.hospitalId,
          validCert.category,
          validCert.percentage,
          validCert.version
        )
      )
        .to.emit(contract, "CertificateIssued")
        .withArgs(
          validCert.id,
          validCert.id,
          validCert.hash,
          validCert.authorityId,
          validCert.doctorId,
          validCert.hospitalId,
          validCert.category,
          validCert.percentage,
          await ethers.provider.getBlock("latest").then((b) => b.timestamp + 1),
          validCert.version
        );
    });

    it("Should reject duplicate certificate issuance with CertificateAlreadyExists error", async function () {
      await contract.issueCertificate(
        validCert.id,
        validCert.hash,
        validCert.authorityId,
        validCert.doctorId,
        validCert.hospitalId,
        validCert.category,
        validCert.percentage,
        validCert.version
      );

      await expect(
        contract.issueCertificate(
          validCert.id,
          validCert.hash,
          validCert.authorityId,
          validCert.doctorId,
          validCert.hospitalId,
          validCert.category,
          validCert.percentage,
          validCert.version
        )
      )
        .to.be.revertedWithCustomError(contract, "CertificateAlreadyExists")
        .withArgs(validCert.id);
    });

    it("Should prevent unauthorized non-owner from issuing certificates", async function () {
      await expect(
        contract.connect(unauthorizedUser).issueCertificate(
          validCert.id,
          validCert.hash,
          validCert.authorityId,
          validCert.doctorId,
          validCert.hospitalId,
          validCert.category,
          validCert.percentage,
          validCert.version
        )
      ).to.be.revertedWithCustomError(contract, "OwnableUnauthorizedAccount");
    });
  });

  describe("3. Input Validation & Edge Cases", function () {
    it("Should revert if certificateId is empty", async function () {
      await expect(
        contract.issueCertificate(
          "",
          validCert.hash,
          validCert.authorityId,
          validCert.doctorId,
          validCert.hospitalId,
          validCert.category,
          validCert.percentage,
          validCert.version
        )
      ).to.be.revertedWithCustomError(contract, "EmptyCertificateId");
    });

    it("Should revert if certificateHash is empty", async function () {
      await expect(
        contract.issueCertificate(
          validCert.id,
          "",
          validCert.authorityId,
          validCert.doctorId,
          validCert.hospitalId,
          validCert.category,
          validCert.percentage,
          validCert.version
        )
      ).to.be.revertedWithCustomError(contract, "EmptyCertificateHash");
    });

    it("Should revert if authorityId is empty", async function () {
      await expect(
        contract.issueCertificate(
          validCert.id,
          validCert.hash,
          "",
          validCert.doctorId,
          validCert.hospitalId,
          validCert.category,
          validCert.percentage,
          validCert.version
        )
      ).to.be.revertedWithCustomError(contract, "EmptyAuthorityId");
    });

    it("Should revert if doctorId is empty", async function () {
      await expect(
        contract.issueCertificate(
          validCert.id,
          validCert.hash,
          validCert.authorityId,
          "",
          validCert.hospitalId,
          validCert.category,
          validCert.percentage,
          validCert.version
        )
      ).to.be.revertedWithCustomError(contract, "EmptyDoctorId");
    });

    it("Should revert if hospitalId is empty", async function () {
      await expect(
        contract.issueCertificate(
          validCert.id,
          validCert.hash,
          validCert.authorityId,
          validCert.doctorId,
          "",
          validCert.category,
          validCert.percentage,
          validCert.version
        )
      ).to.be.revertedWithCustomError(contract, "EmptyHospitalId");
    });

    it("Should revert if disabilityCategory is empty", async function () {
      await expect(
        contract.issueCertificate(
          validCert.id,
          validCert.hash,
          validCert.authorityId,
          validCert.doctorId,
          validCert.hospitalId,
          "",
          validCert.percentage,
          validCert.version
        )
      ).to.be.revertedWithCustomError(contract, "EmptyDisabilityCategory");
    });

    it("Should revert if disabilityPercentage > 100", async function () {
      await expect(
        contract.issueCertificate(
          validCert.id,
          validCert.hash,
          validCert.authorityId,
          validCert.doctorId,
          validCert.hospitalId,
          validCert.category,
          101,
          validCert.version
        )
      )
        .to.be.revertedWithCustomError(contract, "InvalidDisabilityPercentage")
        .withArgs(101);
    });

    it("Should revert if version is 0", async function () {
      await expect(
        contract.issueCertificate(
          validCert.id,
          validCert.hash,
          validCert.authorityId,
          validCert.doctorId,
          validCert.hospitalId,
          validCert.category,
          validCert.percentage,
          0
        )
      )
        .to.be.revertedWithCustomError(contract, "InvalidVersion")
        .withArgs(0);
    });
  });

  describe("4. Certificate Retrieval", function () {
    beforeEach(async function () {
      await contract.issueCertificate(
        validCert.id,
        validCert.hash,
        validCert.authorityId,
        validCert.doctorId,
        validCert.hospitalId,
        validCert.category,
        validCert.percentage,
        validCert.version
      );
    });

    it("Should accurately retrieve stored non-sensitive certificate metadata", async function () {
      const fetched = await contract.getCertificate(validCert.id);

      expect(fetched.certificateId).to.equal(validCert.id);
      expect(fetched.certificateHash).to.equal(validCert.hash);
      expect(fetched.authorityId).to.equal(validCert.authorityId);
      expect(fetched.doctorId).to.equal(validCert.doctorId);
      expect(fetched.hospitalId).to.equal(validCert.hospitalId);
      expect(fetched.disabilityCategory).to.equal(validCert.category);
      expect(fetched.disabilityPercentage).to.equal(validCert.percentage);
      expect(fetched.version).to.equal(validCert.version);
      expect(fetched.status).to.equal(0); // Active enum value
      expect(fetched.issueTimestamp).to.be.gt(0);
    });

    it("Should revert getCertificate for non-existent certificate ID", async function () {
      await expect(contract.getCertificate("UDID-NONEXISTENT"))
        .to.be.revertedWithCustomError(contract, "CertificateNotFound")
        .withArgs("UDID-NONEXISTENT");
    });

    it("Should return false for certificateExists on non-existent ID", async function () {
      expect(await contract.certificateExists("UDID-NONEXISTENT")).to.be.false;
    });

    it("Should return false for isCertificateValid on non-existent ID", async function () {
      expect(await contract.isCertificateValid("UDID-NONEXISTENT")).to.be.false;
    });
  });

  describe("5. Certificate Revocation & Validity Lifecycle", function () {
    beforeEach(async function () {
      await contract.issueCertificate(
        validCert.id,
        validCert.hash,
        validCert.authorityId,
        validCert.doctorId,
        validCert.hospitalId,
        validCert.category,
        validCert.percentage,
        validCert.version
      );
    });

    it("Should allow owner to revoke an active certificate", async function () {
      await expect(contract.revokeCertificate(validCert.id))
        .to.emit(contract, "CertificateRevoked");

      expect(await contract.isCertificateValid(validCert.id)).to.be.false;

      const cert = await contract.getCertificate(validCert.id);
      expect(cert.status).to.equal(1); // Revoked enum value
    });

    it("Should prevent non-owners from revoking certificates", async function () {
      await expect(
        contract.connect(unauthorizedUser).revokeCertificate(validCert.id)
      ).to.be.revertedWithCustomError(contract, "OwnableUnauthorizedAccount");
    });

    it("Should revert when attempting to revoke an already revoked certificate", async function () {
      await contract.revokeCertificate(validCert.id);

      await expect(contract.revokeCertificate(validCert.id))
        .to.be.revertedWithCustomError(contract, "CertificateAlreadyRevoked")
        .withArgs(validCert.id);
    });

    it("Should revert when attempting to revoke a non-existent certificate", async function () {
      await expect(contract.revokeCertificate("UDID-MISSING"))
        .to.be.revertedWithCustomError(contract, "CertificateNotFound")
        .withArgs("UDID-MISSING");
    });
  });
});
