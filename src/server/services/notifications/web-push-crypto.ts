import "server-only";

import {
  createCipheriv,
  createECDH,
  createPrivateKey,
  hkdfSync,
  randomBytes,
  sign,
} from "node:crypto";
import { getServerEnv } from "@/lib/env/server";

export type VapidConfig = {
  publicKey: string;
  privateKey: string;
  subject: string;
};

export type PushSubscriptionTarget = {
  endpoint: string;
  p256dh: string;
  authSecret: string;
};

export type WebPushSendResult =
  | { ok: true; statusCode: number }
  | {
      ok: false;
      statusCode: number | null;
      expired: boolean;
      retryable: boolean;
      errorCode: string;
    };

function toBase64Url(input: Buffer | Uint8Array): string {
  return Buffer.from(input)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function fromBase64Url(input: string): Buffer {
  const normalized = input.trim().replace(/-/g, "+").replace(/_/g, "/");
  const pad = normalized.length % 4 === 0 ? "" : "=".repeat(4 - (normalized.length % 4));
  return Buffer.from(normalized + pad, "base64");
}

/**
 * Validates that a push endpoint is an HTTPS public URL (blocks non-HTTPS,
 * loopback, and link-local metadata endpoints).
 */
export function isValidPushEndpointUrl(rawEndpoint: string): boolean {
  let url: URL;
  try {
    url = new URL(rawEndpoint);
  } catch {
    return false;
  }
  if (url.protocol !== "https:") return false;
  if (url.username || url.password) return false;
  const host = url.hostname.toLowerCase();
  if (!host || host === "localhost" || host.endsWith(".local")) return false;
  if (
    /^(\[?(::1|fe80:|(fc|fd)[0-9a-f]{2}:)|127\.|10\.|192\.168\.|169\.254\.|0\.|172\.(1[6-9]|2\d|3[01])\.)/i.test(
      host,
    )
  ) {
    return false;
  }
  return true;
}

export function readVapidConfigFromEnv(): VapidConfig | null {
  const env = getServerEnv();
  const publicKey = env.VAPID_PUBLIC_KEY.trim();
  const privateKey = env.VAPID_PRIVATE_KEY.trim();
  const subject = (env.VAPID_SUBJECT || "mailto:notifications@issm.in").trim();
  if (!publicKey || !privateKey) return null;
  try {
    const pubBuf = fromBase64Url(publicKey);
    const privBuf = fromBase64Url(privateKey);
    if (pubBuf.length !== 65 || pubBuf[0] !== 0x04 || privBuf.length !== 32) {
      return null;
    }
    return { publicKey, privateKey, subject };
  } catch {
    return null;
  }
}

export function buildVapidJwt(input: {
  audience: string;
  subject: string;
  publicKey: string;
  privateKey: string;
  nowSeconds?: number;
  ttlSeconds?: number;
}): string {
  const pubBuf = fromBase64Url(input.publicKey);
  if (pubBuf.length !== 65 || pubBuf[0] !== 0x04) {
    throw new Error("INVALID_VAPID_PUBLIC_KEY");
  }
  const privBuf = fromBase64Url(input.privateKey);
  if (privBuf.length !== 32) {
    throw new Error("INVALID_VAPID_PRIVATE_KEY");
  }

  const x = toBase64Url(pubBuf.subarray(1, 33));
  const y = toBase64Url(pubBuf.subarray(33, 65));
  const d = toBase64Url(privBuf);

  const keyObject = createPrivateKey({
    key: { kty: "EC", crv: "P-256", x, y, d },
    format: "jwk",
  });

  const now = input.nowSeconds ?? Math.floor(Date.now() / 1000);
  const exp = now + Math.min(Math.max(input.ttlSeconds ?? 12 * 3600, 60), 24 * 3600);
  const header = toBase64Url(Buffer.from(JSON.stringify({ typ: "JWT", alg: "ES256" }), "utf8"));
  const payload = toBase64Url(
    Buffer.from(
      JSON.stringify({
        aud: input.audience,
        exp,
        sub: input.subject,
      }),
      "utf8",
    ),
  );

  const unsigned = `${header}.${payload}`;
  const signature = sign("sha256", Buffer.from(unsigned, "utf8"), {
    key: keyObject,
    dsaEncoding: "ieee-p1363",
  });
  return `${unsigned}.${toBase64Url(signature)}`;
}

/**
 * Encrypts a Web Push payload per RFC 8291 + RFC 8188 (Content-Encoding: aes128gcm).
 */
export function encryptWebPushPayload(input: {
  payload: string | Buffer;
  p256dh: string;
  authSecret: string;
  salt?: Buffer;
}): Buffer {
  const uaPublic = fromBase64Url(input.p256dh);
  if (uaPublic.length !== 65 || uaPublic[0] !== 0x04) {
    throw new Error("INVALID_SUBSCRIPTION_P256DH");
  }
  const authSecret = fromBase64Url(input.authSecret);
  if (authSecret.length !== 16) {
    throw new Error("INVALID_SUBSCRIPTION_AUTH");
  }

  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  const asPublic = ecdh.getPublicKey(null, "uncompressed");
  const sharedSecret = ecdh.computeSecret(uaPublic);

  const webPushInfo = Buffer.concat([
    Buffer.from("WebPush: info\0", "utf8"),
    uaPublic,
    asPublic,
  ]);
  const ikm = Buffer.from(hkdfSync("sha256", sharedSecret, authSecret, webPushInfo, 32));

  const salt = input.salt ?? randomBytes(16);
  const cek = Buffer.from(
    hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: aes128gcm\0", "utf8"), 16),
  );
  const nonce = Buffer.from(
    hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: nonce\0", "utf8"), 12),
  );

  const rawPayload =
    typeof input.payload === "string" ? Buffer.from(input.payload, "utf8") : input.payload;
  // RFC 8188 final record delimiter byte 0x02
  const plaintext = Buffer.concat([rawPayload, Buffer.from([0x02])]);

  const cipher = createCipheriv("aes-128-gcm", cek, nonce);
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();

  const header = Buffer.alloc(16 + 4 + 1 + asPublic.length);
  salt.copy(header, 0);
  header.writeUInt32BE(4096, 16);
  header.writeUInt8(asPublic.length, 20);
  asPublic.copy(header, 21);

  return Buffer.concat([header, ciphertext, authTag]);
}

export async function sendWebPushMessage(input: {
  subscription: PushSubscriptionTarget;
  payload: Record<string, unknown>;
  vapid: VapidConfig;
  urgency?: "very-low" | "low" | "normal" | "high";
  ttlSeconds?: number;
  topic?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}): Promise<WebPushSendResult> {
  if (!isValidPushEndpointUrl(input.subscription.endpoint)) {
    return {
      ok: false,
      statusCode: null,
      expired: true,
      retryable: false,
      errorCode: "INVALID_ENDPOINT",
    };
  }

  let body: Buffer;
  let jwt: string;
  try {
    const endpointUrl = new URL(input.subscription.endpoint);
    jwt = buildVapidJwt({
      audience: endpointUrl.origin,
      subject: input.vapid.subject,
      publicKey: input.vapid.publicKey,
      privateKey: input.vapid.privateKey,
    });
    body = encryptWebPushPayload({
      payload: JSON.stringify(input.payload),
      p256dh: input.subscription.p256dh,
      authSecret: input.subscription.authSecret,
    });
  } catch (error) {
    return {
      ok: false,
      statusCode: null,
      expired: true,
      retryable: false,
      errorCode: error instanceof Error ? error.message : "ENCRYPT_FAILED",
    };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), input.timeoutMs ?? 8_000);
  const fetchFn = input.fetchImpl ?? fetch;

  try {
    const headers: Record<string, string> = {
      "Content-Type": "application/octet-stream",
      "Content-Encoding": "aes128gcm",
      TTL: String(input.ttlSeconds ?? 86_400),
      Urgency: input.urgency ?? "normal",
      Authorization: `vapid t=${jwt}, k=${input.vapid.publicKey}`,
    };
    if (input.topic) {
      headers.Topic = input.topic.slice(0, 32);
    }

    const response = await fetchFn(input.subscription.endpoint, {
      method: "POST",
      headers,
      body: new Uint8Array(body),
      signal: controller.signal,
    });

    if (response.status >= 200 && response.status < 300) {
      return { ok: true, statusCode: response.status };
    }
    if (response.status === 404 || response.status === 410) {
      return {
        ok: false,
        statusCode: response.status,
        expired: true,
        retryable: false,
        errorCode: `HTTP_${response.status}`,
      };
    }
    if (response.status === 429 || response.status >= 500) {
      return {
        ok: false,
        statusCode: response.status,
        expired: false,
        retryable: true,
        errorCode: `HTTP_${response.status}`,
      };
    }
    return {
      ok: false,
      statusCode: response.status,
      expired: false,
      retryable: false,
      errorCode: `HTTP_${response.status}`,
    };
  } catch {
    return {
      ok: false,
      statusCode: null,
      expired: false,
      retryable: true,
      errorCode: "NETWORK_ERROR",
    };
  } finally {
    clearTimeout(timeout);
  }
}
