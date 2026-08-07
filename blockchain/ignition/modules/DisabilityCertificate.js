const { buildModule } = require("@nomicfoundation/hardhat-ignition/modules");

module.exports = buildModule("DisabilityCertificateModule", (m) => {
  const disabilityCertificate = m.contract("DisabilityCertificate");

  return { disabilityCertificate };
});
