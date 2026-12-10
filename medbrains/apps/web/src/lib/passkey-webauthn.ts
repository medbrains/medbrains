import { authApi } from "@medbrains/api/modules/auth";

/** Encodes an ArrayBuffer or Uint8Array to base64url without padding. */
function toBase64Url(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Decodes a base64url string into a Uint8Array suitable for WebAuthn APIs. */
function fromBase64Url(value: string): Uint8Array<ArrayBuffer> {
  const padded =
    value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (value.length % 4)) % 4);
  const binary = atob(padded);
  const out = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

/** True when this browser supports WebAuthn passkeys (Touch ID / Face ID / security keys). */
export function isPasskeySupported(): boolean {
  return typeof window !== "undefined" && typeof window.PublicKeyCredential === "function";
}

/** Enrolls a new WebAuthn passkey on this device and saves it to the signed-in account. */
export async function enrollPasskey(label: string) {
  if (!isPasskeySupported()) throw new Error("This browser does not support passkeys.");
  const raw = await authApi.passkeyRegisterOptions();
  const user = raw.user as { id: string; name: string; displayName: string };
  const exclude = (raw.excludeCredentials as Array<{ id: string; type: "public-key" }>) ?? [];
  const publicKey: PublicKeyCredentialCreationOptions = {
    challenge: fromBase64Url(String(raw.challenge)),
    rp: raw.rp as PublicKeyCredentialRpEntity,
    user: { id: fromBase64Url(user.id), name: user.name, displayName: user.displayName },
    pubKeyCredParams: raw.pubKeyCredParams as PublicKeyCredentialParameters[],
    excludeCredentials: exclude.map((c) => ({ type: "public-key", id: fromBase64Url(c.id) })),
    authenticatorSelection: raw.authenticatorSelection as AuthenticatorSelectionCriteria,
    timeout: Number(raw.timeout ?? 60_000),
    attestation: "none",
  };
  const cred = (await navigator.credentials.create({ publicKey })) as PublicKeyCredential | null;
  if (!cred) throw new Error("Passkey setup was cancelled.");
  const resp = cred.response as AuthenticatorAttestationResponse;
  const spki = resp.getPublicKey?.();
  if (!spki) throw new Error("Browser did not expose passkey public key; update your browser.");
  return authApi.passkeyRegisterVerify({
    label: label.trim() || "This device",
    credential_id: cred.id,
    client_data_json: toBase64Url(resp.clientDataJSON),
    authenticator_data: toBase64Url(resp.getAuthenticatorData()),
    public_key_spki: toBase64Url(spki),
    public_key_algorithm: resp.getPublicKeyAlgorithm(),
  });
}

/** Verifies the signed-in clinician with Touch ID / Face ID / security key to unlock step-up. */
export async function verifyPasskeyStepUp(): Promise<void> {
  if (!isPasskeySupported()) throw new Error("This browser does not support passkeys.");
  const raw = await authApi.passkeyStepUpOptions();
  const allow = (raw.allowCredentials as Array<{ id: string; type: "public-key" }>) ?? [];
  const publicKey: PublicKeyCredentialRequestOptions = {
    challenge: fromBase64Url(String(raw.challenge)),
    rpId: String(raw.rpId),
    allowCredentials: allow.map((c) => ({ type: "public-key", id: fromBase64Url(c.id) })),
    userVerification: "required",
    timeout: Number(raw.timeout ?? 60_000),
  };
  const cred = (await navigator.credentials.get({ publicKey })) as PublicKeyCredential | null;
  if (!cred) throw new Error("Passkey verification was cancelled.");
  const resp = cred.response as AuthenticatorAssertionResponse;
  await authApi.passkeyStepUpVerify({
    credential_id: cred.id,
    client_data_json: toBase64Url(resp.clientDataJSON),
    authenticator_data: toBase64Url(resp.authenticatorData),
    signature: toBase64Url(resp.signature),
  });
}
