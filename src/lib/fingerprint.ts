// Device fingerprint (WebAuthn platform authenticator) login helper.
// Stores credentials locally, gated by the device biometric (Touch ID,
// Windows Hello, Android fingerprint, ...).

const STORAGE_KEY = "murooj_fp_creds_v1";

type StoredCreds = {
  email: string;
  password: string;
  credentialId: string; // base64url
};

const enc = new TextEncoder();

function b64urlToBuf(b64url: string): ArrayBuffer {
  const pad = "=".repeat((4 - (b64url.length % 4)) % 4);
  const b64 = (b64url + pad).replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
}

function bufToB64url(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function getStoredCreds(): StoredCreds | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as StoredCreds) : null;
  } catch {
    return null;
  }
}

export function hasFingerprintEnrolled(): boolean {
  return !!getStoredCreds();
}

export async function isFingerprintSupported(): Promise<boolean> {
  if (typeof window === "undefined") return false;
  if (!window.PublicKeyCredential) return false;
  try {
    return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
  } catch {
    return false;
  }
}

export async function enrollFingerprint(email: string, password: string): Promise<void> {
  const userId = enc.encode(email);
  const challenge = crypto.getRandomValues(new Uint8Array(32));
  const cred = (await navigator.credentials.create({
    publicKey: {
      challenge,
      rp: { name: "المتألق POS", id: window.location.hostname },
      user: {
        id: userId,
        name: email,
        displayName: email,
      },
      pubKeyCredParams: [
        { type: "public-key", alg: -7 },   // ES256
        { type: "public-key", alg: -257 }, // RS256
      ],
      authenticatorSelection: {
        authenticatorAttachment: "platform",
        userVerification: "required",
        residentKey: "preferred",
      },
      timeout: 60000,
      attestation: "none",
    },
  })) as PublicKeyCredential | null;

  if (!cred) throw new Error("تعذّر تسجيل البصمة");

  const stored: StoredCreds = {
    email,
    password,
    credentialId: bufToB64url(cred.rawId),
  };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(stored));
}

export async function loginWithFingerprint(): Promise<{ email: string; password: string }> {
  const stored = getStoredCreds();
  if (!stored) throw new Error("البصمة غير مفعّلة على هذا الجهاز");

  const challenge = crypto.getRandomValues(new Uint8Array(32));
  const assertion = (await navigator.credentials.get({
    publicKey: {
      challenge,
      timeout: 60000,
      rpId: window.location.hostname,
      userVerification: "required",
      allowCredentials: [
        {
          id: b64urlToBuf(stored.credentialId),
          type: "public-key",
          transports: ["internal"],
        },
      ],
    },
  })) as PublicKeyCredential | null;

  if (!assertion) throw new Error("فشل التحقق من البصمة");
  return { email: stored.email, password: stored.password };
}

export function disableFingerprint(): void {
  localStorage.removeItem(STORAGE_KEY);
}
