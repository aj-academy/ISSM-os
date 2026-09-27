import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export function hashVerifyToken(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function safeTimingEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

export function generateWebsiteApiKey(): string {
  return `issm_wl_${randomBytes(24).toString("hex")}`;
}

export function verifyMetaWebhookChallenge(input: {
  mode: string | null;
  verifyToken: string | null;
  challenge: string | null;
  expectedToken: string;
}): string | null {
  if (input.mode !== "subscribe" || !input.verifyToken || !input.challenge) return null;
  if (!safeTimingEqual(input.verifyToken, input.expectedToken)) return null;
  return input.challenge;
}

/**
 * Meta signs payloads with X-Hub-Signature-256: sha256=<hmac>.
 */
export function verifyMetaSignature(
  rawBody: string,
  signatureHeader: string | null,
  appSecret: string,
): boolean {
  if (!signatureHeader || !appSecret) return false;
  const expected = "sha256=" + createHmac("sha256", appSecret).update(rawBody).digest("hex");
  try {
    const left = Buffer.from(signatureHeader);
    const right = Buffer.from(expected);
    if (left.length !== right.length) return false;
    return timingSafeEqual(left, right);
  } catch {
    return false;
  }
}
