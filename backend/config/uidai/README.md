# UIDAI Offline e-KYC certificate

Put UIDAI's **official** Offline e-KYC public key certificate here, named:

    uidai_offline_publickey.cer

Get it only from UIDAI: https://uidai.gov.in/en/data-and-download → "Offline e-KYC public key
certificates" → the newest certificate that has not expired (e.g. `uidai_offline_publickey_2026.cer`).
Rename it to `uidai_offline_publickey.cer`.

Then check it:  `npm run check-uidai-cert`

When UIDAI rotates the certificate, add the new file next to the old one and list both in
`UIDAI_OFFLINE_EKYC_CERT_PATHS` (comma separated) in backend/.env.
