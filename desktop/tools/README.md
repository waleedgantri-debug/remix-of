# Seller activation tool

Open the seller-only HTML tool from the delivered ZIP in a current Edge/Chrome browser. Select the private PEM key, paste the customer's device identifier, and generate a signed license. Send **only the license string** to the customer.

The private key must stay outside this repository and outside every customer installer. Keep an offline second copy. The customer build stages `license-public.mjs` only and excludes `tools/` entirely.

CLI alternative: `node keygen.mjs <device-id> <private-key.pem>`.

Android browser tool: `bun desktop/tools/build-mobile.mjs /tmp/Mazaya-Activation-Android.html` creates a self-contained offline HTML file with no network access. Open it in a JavaScript-capable Android browser and choose the seller's original PEM file each session. It is not an APK. Do not publish the private key, send it to customers, or include it in the HTML. Locking clears the in-memory key; secure the separate key file with the phone's own protection. Test local-file support on the actual phone before relying on it.

Licenses use Ed25519 signatures rather than a shared secret in the customer app; extracting the verifier cannot generate new activation codes.
