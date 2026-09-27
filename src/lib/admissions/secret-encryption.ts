/**
 * Integration secret encryption at rest (AES-256-GCM, Node crypto).
 *
 * The key comes from the server-only ADMISSIONS_SECRETS_ENCRYPTION_KEY env var
 * (base64, 32 bytes) and is never stored in the database. Each envelope binds
 * the institution + integration as additional authenticated data, so a
 * ciphertext copied to another integration/institution fails to decrypt.
 *
 * Pure module (key is passed in) so it can be unit tested; only server-only
 * code may call it with the real key.
 */

import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

export const SECRET_ENVELOPE_VERSION = "v1";

export type EncryptedSecretEnvelope = {
  __issm_enc: typeof SECRET_ENVELOPE_VERSION;
  kid: string;
  iv: string;
  tag: string;
  ct: string;
};

export function parseSecretsEncryptionKey(raw: string | null | undefined): Buffer | null {
  const value = (raw ?? "").trim();
  if (!value) return null;
  const key = Buffer.from(value, "base64");
  return key.length === 32 ? key : null;
}

/** Non-reversible key identifier (for rotation bookkeeping; never the key). */
export function secretsKeyId(key: Buffer) {
  return createHash("sha256").update(key).digest("hex").slice(0, 12);
}

export function integrationSecretsAad(institutionId: string, integrationId: string) {
  return `admissions-integration-secrets:${institutionId}:${integrationId}`;
}

export function communicationChannelSecretsAad(institutionId: string, channelId: string) {
  return `admissions-communication-channel-secrets:${institutionId}:${channelId}`;
}

export function isEncryptedSecretEnvelope(value: unknown): value is EncryptedSecretEnvelope {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  return (
    v.__issm_enc === SECRET_ENVELOPE_VERSION &&
    typeof v.iv === "string" &&
    typeof v.tag === "string" &&
    typeof v.ct === "string"
  );
}

export function encryptSecretPayload(
  payload: Record<string, string>,
  key: Buffer,
  aad: string,
): EncryptedSecretEnvelope {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(aad, "utf8"));
  const ct = Buffer.concat([cipher.update(JSON.stringify(payload), "utf8"), cipher.final()]);
  return {
    __issm_enc: SECRET_ENVELOPE_VERSION,
    kid: secretsKeyId(key),
    iv: iv.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
    ct: ct.toString("base64"),
  };
}

/** Throws when the key is wrong, the AAD differs, or the envelope was tampered with. */
export function decryptSecretPayload(
  envelope: EncryptedSecretEnvelope,
  key: Buffer,
  aad: string,
): Record<string, string> {
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(envelope.iv, "base64"));
  decipher.setAAD(Buffer.from(aad, "utf8"));
  decipher.setAuthTag(Buffer.from(envelope.tag, "base64"));
  const plain = Buffer.concat([
    decipher.update(Buffer.from(envelope.ct, "base64")),
    decipher.final(),
  ]).toString("utf8");
  const parsed = JSON.parse(plain) as unknown;
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("SECRET_ENVELOPE_INVALID");
  }
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
    if (typeof v === "string") out[k] = v;
  }
  return out;
}

/** Legacy rows stored plaintext `{ key: value }` objects. */
export function legacyPlaintextSecrets(value: unknown): Record<string, string> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  if (isEncryptedSecretEnvelope(value)) return null;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (typeof v === "string") out[k] = v;
  }
  return out;
}
