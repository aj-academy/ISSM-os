/**
 * Minimal S3-compatible SigV4 helpers for PutObject / HeadObject / GetObject.
 * No AWS SDK dependency. Least-privilege IAM should allow only these actions.
 */

import { createHash, createHmac } from "node:crypto";

function hmac(key: Buffer | string, data: string): Buffer {
  return createHmac("sha256", key).update(data, "utf8").digest();
}

function sha256Hex(data: Buffer | string): string {
  return createHash("sha256").update(data).digest("hex");
}

function amzDate(d: Date): { amz: string; date: string } {
  const iso = d.toISOString().replace(/[:-]|\.\d{3}/g, "");
  return { amz: iso, date: iso.slice(0, 8) };
}

export type S3CompatibleConfig = {
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  forcePathStyle?: boolean;
};

function objectUrl(cfg: S3CompatibleConfig, key: string): URL {
  const endpoint = cfg.endpoint.replace(/\/$/, "");
  const encodedKey = key
    .split("/")
    .map((p) => encodeURIComponent(p))
    .join("/");
  if (cfg.forcePathStyle !== false) {
    return new URL(`${endpoint}/${cfg.bucket}/${encodedKey}`);
  }
  const host = new URL(endpoint).host;
  return new URL(`https://${cfg.bucket}.${host}/${encodedKey}`);
}

function signingKey(secret: string, date: string, region: string): Buffer {
  const kDate = hmac(`AWS4${secret}`, date);
  const kRegion = hmac(kDate, region);
  const kService = hmac(kRegion, "s3");
  return hmac(kService, "aws4_request");
}

async function signedFetch(
  cfg: S3CompatibleConfig,
  method: string,
  key: string,
  body?: Buffer,
): Promise<Response> {
  const url = objectUrl(cfg, key);
  const now = new Date();
  const { amz, date } = amzDate(now);
  const payloadHash = sha256Hex(body ?? Buffer.alloc(0));
  const host = url.host;
  const canonicalHeaders =
    `host:${host}\n` +
    `x-amz-content-sha256:${payloadHash}\n` +
    `x-amz-date:${amz}\n`;
  const signedHeaders = "host;x-amz-content-sha256;x-amz-date";
  const canonicalRequest = [
    method,
    url.pathname,
    url.searchParams.toString(),
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join("\n");
  const credentialScope = `${date}/${cfg.region}/s3/aws4_request`;
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amz,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join("\n");
  const signature = hmac(signingKey(cfg.secretAccessKey, date, cfg.region), stringToSign).toString(
    "hex",
  );
  const authorization =
    `AWS4-HMAC-SHA256 Credential=${cfg.accessKeyId}/${credentialScope}, ` +
    `SignedHeaders=${signedHeaders}, Signature=${signature}`;

  return fetch(url, {
    method,
    headers: {
      host,
      "x-amz-date": amz,
      "x-amz-content-sha256": payloadHash,
      Authorization: authorization,
      ...(body ? { "Content-Length": String(body.byteLength) } : {}),
      ...(body ? { "Content-Type": "application/octet-stream" } : {}),
    },
    body: body ? new Uint8Array(body) : undefined,
  });
}

/** Single-PUT size ceiling — multipart not implemented; refuse oversized artifacts. */
export const S3_SINGLE_PUT_MAX_BYTES = 64 * 1024 * 1024;

function networkFailure(error: unknown): { ok: false; status: number; message: string } {
  const message = error instanceof Error ? error.message : "network failure";
  return { ok: false, status: 0, message: message.slice(0, 300) };
}

export async function s3PutObject(
  cfg: S3CompatibleConfig,
  key: string,
  body: Buffer,
): Promise<{ ok: true } | { ok: false; status: number; message: string }> {
  if (body.byteLength > S3_SINGLE_PUT_MAX_BYTES) {
    return {
      ok: false,
      status: 413,
      message: `Artifact exceeds single-PUT limit (${S3_SINGLE_PUT_MAX_BYTES} bytes). Multipart not enabled.`,
    };
  }
  try {
    const res = await signedFetch(cfg, "PUT", key, body);
    if (!res.ok) {
      return { ok: false, status: res.status, message: (await res.text()).slice(0, 300) };
    }
    return { ok: true };
  } catch (error) {
    return networkFailure(error);
  }
}

export async function s3HeadObject(
  cfg: S3CompatibleConfig,
  key: string,
): Promise<{ ok: true; contentLength: number | null } | { ok: false; status: number }> {
  try {
    const res = await signedFetch(cfg, "HEAD", key);
    if (!res.ok) return { ok: false, status: res.status };
    const len = res.headers.get("content-length");
    return { ok: true, contentLength: len ? Number(len) : null };
  } catch {
    return { ok: false, status: 0 };
  }
}

export async function s3GetObject(
  cfg: S3CompatibleConfig,
  key: string,
): Promise<{ ok: true; body: Buffer } | { ok: false; status: number }> {
  try {
    const res = await signedFetch(cfg, "GET", key);
    if (!res.ok) return { ok: false, status: res.status };
    return { ok: true, body: Buffer.from(await res.arrayBuffer()) };
  } catch {
    return { ok: false, status: 0 };
  }
}

export function loadS3ConfigFromEnv(): S3CompatibleConfig | null {
  const endpoint = (process.env.ISSM_BACKUP_S3_ENDPOINT ?? "").trim();
  const bucket = (process.env.ISSM_BACKUP_S3_BUCKET ?? "").trim();
  const accessKeyId = (process.env.ISSM_BACKUP_S3_ACCESS_KEY_ID ?? "").trim();
  const secretAccessKey = (process.env.ISSM_BACKUP_S3_SECRET_ACCESS_KEY ?? "").trim();
  const region = (process.env.ISSM_BACKUP_S3_REGION ?? "auto").trim() || "auto";
  if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) return null;
  return {
    endpoint,
    bucket,
    accessKeyId,
    secretAccessKey,
    region,
    forcePathStyle: (process.env.ISSM_BACKUP_S3_FORCE_PATH_STYLE ?? "true") !== "false",
  };
}
