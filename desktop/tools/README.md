# Seller activation tool

Open the seller-only HTML tool from the delivered ZIP in a current Edge/Chrome browser. Select the private PEM key, paste the customer's device identifier, and generate a signed license. Send **only the license string** to the customer.

The private key must stay outside this repository and outside every customer installer. Keep an offline second copy. The customer build stages `license-public.mjs` only and excludes `tools/` entirely.

CLI alternative: `node keygen.mjs <device-id> <private-key.pem>`.

Licenses use Ed25519 signatures rather than a shared secret in the customer app; extracting the verifier cannot generate new activation codes.
