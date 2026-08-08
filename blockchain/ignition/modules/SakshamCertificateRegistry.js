const { buildModule } = require("@nomicfoundation/hardhat-ignition/modules");

module.exports = buildModule("SakshamCertificateRegistryModule", (m) => {
  const sakshamCertificateRegistry = m.contract("SakshamCertificateRegistry");

  return { sakshamCertificateRegistry };
});
