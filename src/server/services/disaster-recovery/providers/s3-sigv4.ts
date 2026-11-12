/**
 * Minimal S3-compatible SigV4 helpers for Put/Head/Get + multipart.
 * No AWS SDK dependency. Least-privilege IAM should allow only required actions.
 */

import { createHash, createHmac } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { pipeline } from "node:stream/promises";
import { Readable, Transform } from "node:stream";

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

function encodeRfc3986(value: string): string {
  return encodeURIComponent(value).replace(/[!'()*]/g, (c) =>
    `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

function objectUrl(cfg: S3CompatibleConfig, key: string, query?: Record<string, string>): URL {
  const endpoint = cfg.endpoint.replace(/\/$/, "");
  const encodedKey = key
    .split("/")
    .map((p) => encodeURIComponent(p))
    .join("/");
  const base =
    cfg.forcePathStyle !== false
      ? `${endpoint}/${cfg.bucket}/${encodedKey}`
      : `https://${cfg.bucket}.${new URL(endpoint).host}/${encodedKey}`;
  const url = new URL(base);
  if (query) {
    for (const [k, v] of Object.entries(query)) {
      url.searchParams.set(k, v);
    }
  }
  return url;
}

function canonicalQuery(query?: Record<string, string>): string {
  if (!query || Object.keys(query).length === 0) return "";
  return Object.keys(query)
    .sort()
    .map((k) => `${encodeRfc3986(k)}=${encodeRfc3986(query[k]!)}`)
    .join("&");
}

function signingKey(secret: string, date: string, region: string): Buffer {
  const kDate = hmac(`AWS4${secret}`, date);
  const kRegion = hmac(kDate, region);
  const kService = hmac(kRegion, "s3");
  return hmac(kService, "aws4_request");
}

type SignedFetchInput = {
  cfg: S3CompatibleConfig;
  method: string;
  key: string;
  query?: Record<string, string>;
  body?: Buffer | ReadableStream | null;
  payloadSha256Hex: string;
  contentLength?: number;
  contentType?: string;
  extraHeaders?: Record<string, string>;
};

async function signedFetch(input: SignedFetchInput): Promise<Response> {
  const url = objectUrl(input.cfg, input.key, input.query);
  const now = new Date();
  const { amz, date } = amzDate(now);
  const host = url.host;
  const payloadHash = input.payloadSha256Hex;
  const headers: Record<string, string> = {
    host,
    "x-amz-content-sha256": payloadHash,
    "x-amz-date": amz,
  };
  if (input.extraHeaders) {
    for (const [k, v] of Object.entries(input.extraHeaders)) {
      headers[k.toLowerCase()] = v;
    }
  }
  if (input.contentLength !== undefined) {
    headers["content-length"] = String(input.contentLength);
  }
  if (input.contentType) {
    headers["content-type"] = input.contentType;
  }

  const signedHeaderNames = Object.keys(headers).sort();
  const canonicalHeaders = signedHeaderNames
    .map((name) => `${name}:${headers[name]!.trim()}`)
    .join("\n");
  const signedHeaders = signedHeaderNames.join(";");
  const canonicalRequest = [
    input.method,
    url.pathname,
    canonicalQuery(input.query),
    `${canonicalHeaders}\n`,
    signedHeaders,
    payloadHash,
  ].join("\n");
  const credentialScope = `${date}/${input.cfg.region}/s3/aws4_request`;
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amz,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join("\n");
  const signature = hmac(
    signingKey(input.cfg.secretAccessKey, date, input.cfg.region),
    stringToSign,
  ).toString("hex");
  const authorization =
    `AWS4-HMAC-SHA256 Credential=${input.cfg.accessKeyId}/${credentialScope}, ` +
    `SignedHeaders=${signedHeaders}, Signature=${signature}`;

  const init: RequestInit & { duplex?: "half" } = {
    method: input.method,
    headers: {
      ...headers,
      Authorization: authorization,
    },
    body:
      input.body === undefined || input.body === null
        ? undefined
        : Buffer.isBuffer(input.body)
          ? new Uint8Array(input.body)
          : input.body,
  };
  if (input.body && !Buffer.isBuffer(input.body)) {
    init.duplex = "half";
  }
  return fetch(url, init);
}

/** Single-PUT size ceiling for non-multipart uploads. */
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
    const res = await signedFetch({
      cfg,
      method: "PUT",
      key,
      body,
      payloadSha256Hex: sha256Hex(body),
      contentLength: body.byteLength,
      contentType: "application/octet-stream",
    });
    if (!res.ok) {
      return { ok: false, status: res.status, message: (await res.text()).slice(0, 300) };
    }
    return { ok: true };
  } catch (error) {
    return networkFailure(error);
  }
}

/** PutObject from disk: hash is provided (precomputed) and body is streamed — no full-file Buffer. */
export async function s3PutObjectFromFile(
  cfg: S3CompatibleConfig,
  key: string,
  filePath: string,
  opts: { payloadSha256Hex: string; contentLength: number; maxBytes?: number },
): Promise<{ ok: true } | { ok: false; status: number; message: string }> {
  const maxBytes = opts.maxBytes ?? S3_SINGLE_PUT_MAX_BYTES;
  if (opts.contentLength > maxBytes) {
    return {
      ok: false,
      status: 413,
      message: `Artifact exceeds single-PUT limit (${maxBytes} bytes). Use multipart.`,
    };
  }
  try {
    const stream = Readable.toWeb(
      createReadStream(filePath, { highWaterMark: 1024 * 1024 }),
    ) as ReadableStream;
    const res = await signedFetch({
      cfg,
      method: "PUT",
      key,
      body: stream,
      payloadSha256Hex: opts.payloadSha256Hex,
      contentLength: opts.contentLength,
      contentType: "application/octet-stream",
    });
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
    const res = await signedFetch({
      cfg,
      method: "HEAD",
      key,
      payloadSha256Hex: sha256Hex(Buffer.alloc(0)),
    });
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
    const res = await signedFetch({
      cfg,
      method: "GET",
      key,
      payloadSha256Hex: sha256Hex(Buffer.alloc(0)),
    });
    if (!res.ok) return { ok: false, status: res.status };
    return { ok: true, body: Buffer.from(await res.arrayBuffer()) };
  } catch {
    return { ok: false, status: 0 };
  }
}

async function streamGetObject(
  cfg: S3CompatibleConfig,
  key: string,
  onChunk: (chunk: Buffer) => void,
): Promise<{ ok: true; bytes: number } | { ok: false; status: number }> {
  try {
    const res = await signedFetch({
      cfg,
      method: "GET",
      key,
      payloadSha256Hex: sha256Hex(Buffer.alloc(0)),
    });
    if (!res.ok || !res.body) return { ok: false, status: res.status };
    let bytes = 0;
    const nodeReadable = Readable.fromWeb(res.body as import("stream/web").ReadableStream);
    for await (const chunk of nodeReadable) {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      bytes += buf.byteLength;
      onChunk(buf);
    }
    return { ok: true, bytes };
  } catch {
    return { ok: false, status: 0 };
  }
}

/** Stream GetObject and compute SHA-256 without retaining the full object. */
export async function s3GetObjectSha256(
  cfg: S3CompatibleConfig,
  key: string,
): Promise<{ ok: true; bytes: number; sha256: string } | { ok: false; status: number }> {
  const hash = createHash("sha256");
  const streamed = await streamGetObject(cfg, key, (chunk) => hash.update(chunk));
  if (!streamed.ok) return streamed;
  return { ok: true, bytes: streamed.bytes, sha256: hash.digest("hex") };
}

/** Stream GetObject to disk while computing SHA-256 (bounded memory). */
export async function s3GetObjectToFile(
  cfg: S3CompatibleConfig,
  key: string,
  destinationPath: string,
): Promise<{ ok: true; bytes: number; sha256: string } | { ok: false; status: number }> {
  try {
    const hash = createHash("sha256");
    let bytes = 0;
    const out = createWriteStream(destinationPath);
    const res = await signedFetch({
      cfg,
      method: "GET",
      key,
      payloadSha256Hex: sha256Hex(Buffer.alloc(0)),
    });
    if (!res.ok || !res.body) return { ok: false, status: res.status };
    const nodeReadable = Readable.fromWeb(res.body as import("stream/web").ReadableStream);
    await pipeline(
      nodeReadable,
      new Transform({
        transform(chunk, _enc, cb) {
          bytes += chunk.byteLength;
          hash.update(chunk);
          cb(null, chunk);
        },
      }),
      out,
    );
    return { ok: true, bytes, sha256: hash.digest("hex") };
  } catch {
    return { ok: false, status: 0 };
  }
}

function parseUploadId(xml: string): string | null {
  const match = xml.match(/<UploadId>([^<]+)<\/UploadId>/);
  return match?.[1] ?? null;
}

export async function s3CreateMultipartUpload(
  cfg: S3CompatibleConfig,
  key: string,
): Promise<{ ok: true; uploadId: string } | { ok: false; status: number; message: string }> {
  try {
    const res = await signedFetch({
      cfg,
      method: "POST",
      key,
      query: { uploads: "" },
      payloadSha256Hex: sha256Hex(Buffer.alloc(0)),
      contentLength: 0,
      contentType: "application/octet-stream",
    });
    const text = await res.text();
    if (!res.ok) {
      return { ok: false, status: res.status, message: text.slice(0, 300) };
    }
    const uploadId = parseUploadId(text);
    if (!uploadId) {
      return { ok: false, status: res.status, message: "CreateMultipartUpload missing UploadId." };
    }
    return { ok: true, uploadId };
  } catch (error) {
    return networkFailure(error);
  }
}

export async function s3UploadPart(
  cfg: S3CompatibleConfig,
  key: string,
  uploadId: string,
  partNumber: number,
  body: Buffer,
): Promise<{ ok: true; etag: string } | { ok: false; status: number; message: string }> {
  try {
    const res = await signedFetch({
      cfg,
      method: "PUT",
      key,
      query: {
        partNumber: String(partNumber),
        uploadId,
      },
      body,
      payloadSha256Hex: sha256Hex(body),
      contentLength: body.byteLength,
      contentType: "application/octet-stream",
    });
    if (!res.ok) {
      return { ok: false, status: res.status, message: (await res.text()).slice(0, 300) };
    }
    const etag = res.headers.get("etag") ?? res.headers.get("ETag");
    if (!etag) {
      return { ok: false, status: res.status, message: "UploadPart missing ETag." };
    }
    return { ok: true, etag: etag.replaceAll('"', "") };
  } catch (error) {
    return networkFailure(error);
  }
}

export async function s3CompleteMultipartUpload(
  cfg: S3CompatibleConfig,
  key: string,
  uploadId: string,
  parts: Array<{ partNumber: number; etag: string }>,
): Promise<{ ok: true } | { ok: false; status: number; message: string }> {
  const xml =
    `<?xml version="1.0" encoding="UTF-8"?>` +
    `<CompleteMultipartUpload>` +
    parts
      .map(
        (p) =>
          `<Part><PartNumber>${p.partNumber}</PartNumber><ETag>"${p.etag.replaceAll('"', "")}"</ETag></Part>`,
      )
      .join("") +
    `</CompleteMultipartUpload>`;
  const body = Buffer.from(xml, "utf8");
  try {
    const res = await signedFetch({
      cfg,
      method: "POST",
      key,
      query: { uploadId },
      body,
      payloadSha256Hex: sha256Hex(body),
      contentLength: body.byteLength,
      contentType: "application/xml",
    });
    if (!res.ok) {
      return { ok: false, status: res.status, message: (await res.text()).slice(0, 300) };
    }
    return { ok: true };
  } catch (error) {
    return networkFailure(error);
  }
}

export async function s3AbortMultipartUpload(
  cfg: S3CompatibleConfig,
  key: string,
  uploadId: string,
): Promise<{ ok: true } | { ok: false; status: number; message: string }> {
  try {
    const res = await signedFetch({
      cfg,
      method: "DELETE",
      key,
      query: { uploadId },
      payloadSha256Hex: sha256Hex(Buffer.alloc(0)),
    });
    if (!res.ok && res.status !== 204) {
      return { ok: false, status: res.status, message: (await res.text()).slice(0, 300) };
    }
    return { ok: true };
  } catch (error) {
    return networkFailure(error);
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
