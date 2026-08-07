// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/access/Ownable.sol";

/**
 * @title DisabilityCertificate
 * @dev Smart contract for issuing and verifying disability certificates on-chain.
 * Integrates with the Disability Certification and Support Platform.
 */
contract DisabilityCertificate is Ownable {
    
    struct Certificate {
        string certificateNumber;
        string certificateHash;
        string disabilityType;
        uint8 disabilityPercentage;
        uint256 issuedDate;
        bool isValid;
    }

    // Mapping from certificateNumber to Certificate details
    mapping(string => Certificate) private _certificates;
    
    // Quick existence lookup mapping
    mapping(string => bool) private _exists;

    // Total certificate count
    uint256 public totalCertificates;

    // Events
    event CertificateIssued(
        string indexed certificateNumber,
        string certificateHash,
        string disabilityType,
        uint8 disabilityPercentage,
        uint256 issuedDate
    );

    event CertificateRevoked(
        string indexed certificateNumber,
        uint256 revokedDate
    );

    /**
     * @dev Initializes the contract setting the deployer as the initial owner.
     */
    constructor() Ownable(msg.sender) {}

    /**
     * @notice Issue a new disability certificate on-chain.
     * @param certNum Unique certificate identifier (e.g. UDID-12345678)
     * @param certHash SHA-256 hash of the generated certificate payload/PDF
     * @param disType Type of disability (e.g. Locomotor Disability)
     * @param disPct Percentage of disability (0-100)
     */
    function issueCertificate(
        string memory certNum,
        string memory certHash,
        string memory disType,
        uint8 disPct
    ) external onlyOwner {
        require(bytes(certNum).length > 0, "Certificate number cannot be empty");
        require(bytes(certHash).length > 0, "Certificate hash cannot be empty");
        require(disPct <= 100, "Disability percentage must be between 0 and 100");
        require(!_exists[certNum], "Certificate already issued");

        _certificates[certNum] = Certificate({
            certificateNumber: certNum,
            certificateHash: certHash,
            disabilityType: disType,
            disabilityPercentage: disPct,
            issuedDate: block.timestamp,
            isValid: true
        });

        _exists[certNum] = true;
        totalCertificates++;

        emit CertificateIssued(
            certNum,
            certHash,
            disType,
            disPct,
            block.timestamp
        );
    }

    /**
     * @notice Verify a certificate by its unique certificate number.
     * @param certNum Unique certificate identifier
     */
    function verifyCertificate(string memory certNum)
        external
        view
        returns (
            string memory certificateNumber,
            string memory certificateHash,
            string memory disabilityType,
            uint8 disabilityPercentage,
            uint256 issuedDate,
            bool isValid
        )
    {
        require(_exists[certNum], "Certificate does not exist");
        Certificate memory cert = _certificates[certNum];
        return (
            cert.certificateNumber,
            cert.certificateHash,
            cert.disabilityType,
            cert.disabilityPercentage,
            cert.issuedDate,
            cert.isValid
        );
    }

    /**
     * @notice Revoke an existing certificate.
     * @param certNum Unique certificate identifier to revoke
     */
    function revokeCertificate(string memory certNum) external onlyOwner {
        require(_exists[certNum], "Certificate does not exist");
        require(_certificates[certNum].isValid, "Certificate is already revoked");

        _certificates[certNum].isValid = false;
        emit CertificateRevoked(certNum, block.timestamp);
    }

    /**
     * @notice Check if a certificate is currently valid.
     * @param certNum Unique certificate identifier
     */
    function isCertificateValid(string memory certNum) external view returns (bool) {
        if (!_exists[certNum]) return false;
        return _certificates[certNum].isValid;
    }
}
