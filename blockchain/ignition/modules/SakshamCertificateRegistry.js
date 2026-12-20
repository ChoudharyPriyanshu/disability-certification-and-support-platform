const { buildModule } = require("@nomicfoundation/hardhat-ignition/modules");

// Parameters: admin (DEFAULT_ADMIN_ROLE — cold wallet/multisig), issuer (ISSUER_ROLE — backend wallet).
// Both default to the first account, which is only appropriate for local testing.
module.exports = buildModule("SakshamCertificateRegistryModule", (m) => {
  const admin = m.getParameter("admin", m.getAccount(0));
  const issuer = m.getParameter("issuer", m.getAccount(0));
  const sakshamCertificateRegistry = m.contract("SakshamCertificateRegistry", [admin, issuer]);

  return { sakshamCertificateRegistry };
});
