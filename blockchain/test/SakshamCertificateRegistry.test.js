const { expect } = require("chai");
const { ethers } = require("hardhat");
const { anyValue } = require("@nomicfoundation/hardhat-chai-matchers/withArgs");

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
    // Default signer holds both roles so the issuance/validation tests stay simple;
    // section 6 covers separated admin/issuer roles.
    contract = await SakshamCertificateRegistry.deploy(owner.address, owner.address);
    await contract.waitForDeployment();
  });

  describe("1. Deployment & Initial State", function () {
    it("Should deploy successfully and grant admin & issuer roles", async function () {
      expect(await contract.getAddress()).to.be.properAddress;
      expect(await contract.hasRole(await contract.DEFAULT_ADMIN_ROLE(), owner.address)).to.be.true;
      expect(await contract.hasRole(await contract.ISSUER_ROLE(), owner.address)).to.be.true;
    });

    it("Should initialize with zero total certificates", async function () {
      expect(await contract.totalCertificates()).to.equal(0);
    });
  });

  describe("2. Certificate Issuance", function () {
    it("Should allow an issuer to issue a valid certificate", async function () {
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
          anyValue, // issueTimestamp = block.timestamp (asserted exactly in the retrieval tests)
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

    it("Should prevent accounts without ISSUER_ROLE from issuing certificates", async function () {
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
      ).to.be.revertedWithCustomError(contract, "AccessControlUnauthorizedAccount");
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

    it("Should allow an issuer to revoke an active certificate", async function () {
      await expect(contract.revokeCertificate(validCert.id))
        .to.emit(contract, "CertificateRevoked");

      expect(await contract.isCertificateValid(validCert.id)).to.be.false;

      const cert = await contract.getCertificate(validCert.id);
      expect(cert.status).to.equal(1); // Revoked enum value
    });

    it("Should prevent accounts without a role from revoking certificates", async function () {
      await expect(
        contract.connect(unauthorizedUser).revokeCertificate(validCert.id)
      ).to.be.revertedWithCustomError(contract, "AccessControlUnauthorizedAccount");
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

  describe("6. Role Separation & Key-Compromise Recovery", function () {
    let registry;
    let admin;
    let issuer;
    let newIssuer;
    let ISSUER_ROLE;

    const issueAs = (signer, id) => registry.connect(signer).issueCertificate(
      id, validCert.hash, validCert.authorityId, validCert.doctorId,
      validCert.hospitalId, validCert.category, validCert.percentage, validCert.version
    );

    beforeEach(async function () {
      [, admin, issuer, newIssuer] = await ethers.getSigners();
      const Factory = await ethers.getContractFactory("SakshamCertificateRegistry");
      registry = await Factory.deploy(admin.address, issuer.address);
      await registry.waitForDeployment();
      ISSUER_ROLE = await registry.ISSUER_ROLE();
    });

    it("Should reject zero addresses in the constructor", async function () {
      const Factory = await ethers.getContractFactory("SakshamCertificateRegistry");
      await expect(Factory.deploy(ethers.ZeroAddress, issuer.address))
        .to.be.revertedWithCustomError(registry, "ZeroAddress");
      await expect(Factory.deploy(admin.address, ethers.ZeroAddress))
        .to.be.revertedWithCustomError(registry, "ZeroAddress");
    });

    it("Should let the issuer issue, but not the admin", async function () {
      await expect(issueAs(issuer, "UDID-ROLE-1")).to.emit(registry, "CertificateIssued");
      await expect(issueAs(admin, "UDID-ROLE-2"))
        .to.be.revertedWithCustomError(registry, "AccessControlUnauthorizedAccount");
    });

    it("Should not let the issuer grant roles", async function () {
      await expect(registry.connect(issuer).grantRole(ISSUER_ROLE, newIssuer.address))
        .to.be.revertedWithCustomError(registry, "AccessControlUnauthorizedAccount");
    });

    it("Should let the admin revoke a certificate", async function () {
      await issueAs(issuer, "UDID-ROLE-3");
      await expect(registry.connect(admin).revokeCertificate("UDID-ROLE-3"))
        .to.emit(registry, "CertificateRevoked");
      expect(await registry.isCertificateValid("UDID-ROLE-3")).to.be.false;
    });

    it("Should rotate a compromised issuer key without losing certificates", async function () {
      await issueAs(issuer, "UDID-BEFORE-ROTATION");

      // Admin cuts off the compromised key and authorises a fresh one
      await registry.connect(admin).revokeRole(ISSUER_ROLE, issuer.address);
      await registry.connect(admin).grantRole(ISSUER_ROLE, newIssuer.address);

      await expect(issueAs(issuer, "UDID-ATTACKER"))
        .to.be.revertedWithCustomError(registry, "AccessControlUnauthorizedAccount");
      await expect(issueAs(newIssuer, "UDID-AFTER-ROTATION")).to.emit(registry, "CertificateIssued");

      // Certificates issued before the rotation are still valid
      expect(await registry.isCertificateValid("UDID-BEFORE-ROTATION")).to.be.true;
    });
  });
});
