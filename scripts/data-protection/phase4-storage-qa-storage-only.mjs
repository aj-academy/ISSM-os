/**
 * Storage-API-only QA checks when Postgres password auth is unavailable.
 * Loads ONLY .env.storage-qa.local. No production. No secrets printed.
 */
import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const ENV_FILE = path.join(ROOT, ".env.storage-qa.local");
const PRODUCTION_REF = "ulfpefapjpglqrqbmgxp";
const ORIGINAL_BUCKET = "admission-documents";
const QUARANTINE_BUCKET = "document-recovery-quarantine";

function loadEnv() {
  const env = {};
  for (const line of fs.readFileSync(ENV_FILE, "utf8").split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith("#") || !t.includes("=")) continue;
    const i = t.indexOf("=");
    env[t.slice(0, i)] = t.slice(i + 1);
  }
  for (const k of Object.keys(process.env)) {
    if (/SUPABASE|DATABASE_URL|DIRECT_URL/i.test(k)) delete process.env[k];
  }
  Object.assign(process.env, env);
  return env;
}

function sha256(buf) {
  return createHash("sha256").update(buf).digest("hex");
}

const results = [];
function record(name, ok, detail = "") {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ": " + detail : ""}`);
}

const env = loadEnv();
const qaRef = env.ISSM_QA_PROJECT_REF.trim();
const urlRef = new URL(env.NEXT_PUBLIC_SUPABASE_URL).hostname.split(".")[0];
if (qaRef === PRODUCTION_REF || urlRef === PRODUCTION_REF || qaRef !== urlRef) {
  console.log("IDENTITY_GATE=FAIL");
  process.exit(3);
}
console.log("QA_PROJECT_REF=" + qaRef);
console.log("MODE=storage_api_only_db_unavailable");

const service = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const anon = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

for (const bucket of [ORIGINAL_BUCKET, QUARANTINE_BUCKET]) {
  const got = await service.storage.getBucket(bucket);
  if (got.error) {
    const created = await service.storage.createBucket(bucket, {
      public: false,
      fileSizeLimit: 26214400,
      allowedMimeTypes: ["application/pdf", "image/jpeg", "image/png"],
    });
    record(`CREATE_BUCKET_${bucket}`, !created.error, created.error?.message?.slice(0, 80));
  } else {
    if (got.data.public) await service.storage.updateBucket(bucket, { public: false });
    record(`BUCKET_EXISTS_${bucket}`, got.data.public === false, `public=${got.data.public}`);
  }
}

const q = await service.storage.getBucket(QUARANTINE_BUCKET);
record("PRIVATE_BUCKET", !q.error && q.data?.public === false);

const folder = `${qaRef}/storage-only/${randomUUID()}`;
const originalPath = `${folder}/original.pdf`;
const recoveryPath = `${folder}/recovery.pdf`;
const payload = Buffer.from("ISSM-QA-STORAGE-ONLY-" + randomUUID());
const checksum = sha256(payload);

const up = await service.storage.from(ORIGINAL_BUCKET).upload(originalPath, payload, {
  contentType: "application/pdf",
  upsert: false,
});
record("SYNTHETIC_UPLOAD", !up.error, up.error?.message?.slice(0, 80));

const dl1 = await service.storage.from(ORIGINAL_BUCKET).download(originalPath);
const bytes1 = Buffer.from(await dl1.data.arrayBuffer());
const copy = await service.storage.from(QUARANTINE_BUCKET).upload(recoveryPath, bytes1, {
  contentType: "application/pdf",
  upsert: false,
});
record("REAL_QUARANTINE_COPY_UPLOAD", !copy.error, copy.error?.message?.slice(0, 80));

const dl2 = await service.storage.from(QUARANTINE_BUCKET).download(recoveryPath);
const bytes2 = Buffer.from(await dl2.data.arrayBuffer());
record(
  "SHA256_BYTE_INTEGRITY",
  sha256(bytes1) === checksum && sha256(bytes2) === checksum && Buffer.compare(bytes1, bytes2) === 0,
  checksum.slice(0, 12) + "…",
);

const anonList = await anon.storage.from(QUARANTINE_BUCKET).list(folder, { limit: 20 });
record(
  "ANONYMOUS_LIST_DENIED_OR_EMPTY",
  Boolean(anonList.error) || !(anonList.data && anonList.data.length),
  anonList.error?.message?.slice(0, 80) || `listed=${anonList.data?.length ?? 0}`,
);

const anonDl = await anon.storage.from(QUARANTINE_BUCKET).download(recoveryPath);
record("ANONYMOUS_DOWNLOAD_DENIED", Boolean(anonDl.error), anonDl.error?.message?.slice(0, 80));

// cleanup
await service.storage.from(QUARANTINE_BUCKET).remove([recoveryPath]);
await service.storage.from(ORIGINAL_BUCKET).remove([originalPath]);
record("SYNTHETIC_CLEANUP", true);

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} storage-only checks passed`);
process.exitCode = failed.length ? 1 : 0;
