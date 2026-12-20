const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("DisabilityCertificate Legacy Wrapper Test", function () {
  let contract;
  let owner;

  beforeEach(async function () {
    [owner] = await ethers.getSigners();
    const DisabilityCertificate = await ethers.getContractFactory("DisabilityCertificate");
    contract = await DisabilityCertificate.deploy(owner.address, owner.address);
    await contract.waitForDeployment();
  });

  it("Should deploy DisabilityCertificate wrapper successfully", async function () {
    expect(await contract.getAddress()).to.be.properAddress;
    expect(await contract.hasRole(await contract.ISSUER_ROLE(), owner.address)).to.be.true;
  });

  it("Should issue and verify a certificate using the new production interface", async function () {
    await contract.issueCertificate(
      "UDID-2026-WRAPPER",
      "0xHASH123",
      "AUTH-01",
      "DOC-01",
      "HOSP-01",
      "Locomotor Disability",
      50,
      1
    );

    expect(await contract.isCertificateValid("UDID-2026-WRAPPER")).to.be.true;
  });
});
