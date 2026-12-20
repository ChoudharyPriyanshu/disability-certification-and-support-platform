const { buildModule } = require("@nomicfoundation/hardhat-ignition/modules");

module.exports = buildModule("DisabilityCertificateModule", (m) => {
  const admin = m.getParameter("admin", m.getAccount(0));
  const issuer = m.getParameter("issuer", m.getAccount(0));
  const disabilityCertificate = m.contract("DisabilityCertificate", [admin, issuer]);

  return { disabilityCertificate };
});
