// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "./SakshamCertificateRegistry.sol";

/**
 * @title DisabilityCertificate
 * @dev Legacy wrapper pointing to SakshamCertificateRegistry for backward compatibility.
 */
contract DisabilityCertificate is SakshamCertificateRegistry {
    constructor(address admin, address issuer) SakshamCertificateRegistry(admin, issuer) {}
}
