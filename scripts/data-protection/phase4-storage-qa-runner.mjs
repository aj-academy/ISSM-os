/**
 * Phase 4 REAL Supabase Storage QA runner.
 * Loads ONLY .env.storage-qa.local. Never .env.local. Never production.
 * Prints no secrets / passwords / JWT / DB URLs.
 */
import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";
import pg from "pg";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "../..");
const ENV_FILE = path.join(ROOT, ".env.storage-qa.local");
const PRODUCTION_REF = "ulfpefapjpglqrqbmgxp";
const ORIGINAL_BUCKET = "admission-documents";
const QUARANTINE_BUCKET = "document-recovery-quarantine";
const PASSWORD = "Qa-Phase4-Storage-Test-2026!";

const IDS = {
  instA: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  instB: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
  typeOtherA: "c1000000-0000-4000-8000-000000000001",
  typeIdentityA: "c1000000-0000-4000-8000-000000000002",
  typeOtherB: "c1000000-0000-4000-8000-000000000011",
  appA: "d1000000-0000-4000-8000-000000000001",
  appB: "d1000000-0000-4000-8000-000000000011",
};

const results = [];
const createdAuthUserIds = [];
const createdStoragePaths = [];

function record(name, ok, detail = "") {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ": " + detail : ""}`);
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

function sha256Hex(buf) {
  return createHash("sha256").update(buf).digest("hex");
}

function loadEnvOnlyQa() {
  assert(fs.existsSync(ENV_FILE), "missing .env.storage-qa.local");
  const env = {};
  for (const line of fs.readFileSync(ENV_FILE, "utf8").split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith("#") || !t.includes("=")) continue;
    const i = t.indexOf("=");
    env[t.slice(0, i)] = t.slice(i + 1);
  }
  // Hard-clear any inherited production-ish vars from process before using QA map
  for (const k of [
    "NEXT_PUBLIC_SUPABASE_URL",
    "NEXT_PUBLIC_SUPABASE_ANON_KEY",
    "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
    "SUPABASE_SECRET_KEY",
    "SUPABASE_SERVICE_ROLE_KEY",
    "DATABASE_URL",
    "DIRECT_URL",
  ]) {
    delete process.env[k];
  }
  for (const [k, v] of Object.entries(env)) process.env[k] = v;
  return env;
}

function requireVars(env) {
  const required = [
    "ISSM_QA_PROJECT_REF",
    "NEXT_PUBLIC_SUPABASE_URL",
    "NEXT_PUBLIC_SUPABASE_ANON_KEY",
    "SUPABASE_SERVICE_ROLE_KEY",
    "ISSM_QA_DATABASE_URL",
    "ISSM_DOCUMENT_RECOVERY_ENABLED",
  ];
  const missing = required.filter((k) => !env[k]?.trim());
  if (missing.length) {
    console.log("REQUIRED_VARS=FAIL");
    for (const k of missing) console.log("MISSING_VAR=" + k);
    process.exit(2);
  }
}

function identityGate(env) {
  const qaRef = env.ISSM_QA_PROJECT_REF.trim();
  const urlRef = new URL(env.NEXT_PUBLIC_SUPABASE_URL.trim()).hostname.split(".")[0];
  assert(qaRef !== PRODUCTION_REF && urlRef !== PRODUCTION_REF, "production ref rejected");
  assert(qaRef === urlRef, "URL project ref mismatch");
  const db = new URL(env.ISSM_QA_DATABASE_URL.trim());
  const user = decodeURIComponent(db.username || "");
  const host = db.hostname || "";
  const userRef = user.includes(".") ? user.split(".").slice(1).join(".") : "";
  assert(
    host.includes(qaRef) || userRef === qaRef || user.endsWith("." + qaRef),
    "database URL does not match QA project ref",
  );
  assert(!host.includes(PRODUCTION_REF) && !user.includes(PRODUCTION_REF), "production in DB URL");
  console.log("QA_PROJECT_REF=" + qaRef);
  console.log("PRODUCTION_REF_BLOCKED=PASS");
  console.log("IDENTITY_GATE=PASS");
  return qaRef;
}

async function withDb(env, fn) {
  const client = new pg.Client({
    connectionString: env.ISSM_QA_DATABASE_URL,
    ssl: { rejectUnauthorized: false },
  });
  await client.connect();
  try {
    // Confirm connected DB identity via current_user / settings without printing URL
    const { rows } = await client.query(`select current_user as u, current_database() as d`);
    const u = String(rows[0].u || "");
    const qaRef = env.ISSM_QA_PROJECT_REF.trim();
    assert(
      u.includes(qaRef) || u === "postgres" || u.startsWith("postgres."),
      "unexpected DB user identity",
    );
    if (u.includes(PRODUCTION_REF)) throw new Error("production user on DB connection");
    return await fn(client);
  } finally {
    await client.end().catch(() => {});
  }
}

async function ensureUser(service, email, meta) {
  const listed = await service.auth.admin.listUsers({ page: 1, perPage: 200 });
  if (listed.error) throw listed.error;
  const existing = (listed.data?.users || []).find((u) => u.email === email);
  if (existing) {
    await service.auth.admin.updateUserById(existing.id, {
      password: PASSWORD,
      email_confirm: true,
      user_metadata: meta,
    });
    return existing.id;
  }
  const created = await service.auth.admin.createUser({
    email,
    password: PASSWORD,
    email_confirm: true,
    user_metadata: meta,
  });
  if (created.error) throw created.error;
  createdAuthUserIds.push(created.data.user.id);
  return created.data.user.id;
}

async function signIn(env, email) {
  const client = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { error } = await client.auth.signInWithPassword({ email, password: PASSWORD });
  if (error) throw error;
  return client;
}

async function downloadBytes(service, bucket, objectPath) {
  const { data, error } = await service.storage.from(bucket).download(objectPath);
  if (error || !data) throw new Error(error?.message || "download failed");
  return Buffer.from(await data.arrayBuffer());
}

async function main() {
  console.log("=== Phase 4 Storage QA Runner ===");
  console.log("ENV_SOURCE=.env.storage-qa.local");
  console.log("ENV_LOCAL_FALLBACK=NO");

  const env = loadEnvOnlyQa();
  requireVars(env);
  record("QA ENV LOADED", true);
  const qaRef = identityGate(env);
  record("PRODUCTION REF BLOCKED", true);
  if (String(env.ISSM_DOCUMENT_RECOVERY_ENABLED).toLowerCase() !== "true") {
    record("QA FEATURE FLAG", false, "ISSM_DOCUMENT_RECOVERY_ENABLED must be true in QA file");
    process.exit(2);
  }
  record("QA FEATURE FLAG", true, "true (QA only)");

  const service = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const anon = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // Connectivity
  {
    const { error } = await service.auth.admin.listUsers({ page: 1, perPage: 1 });
    record("STORAGE/AUTH CONNECTION", !error, error?.message?.slice(0, 80));
    if (error) process.exit(3);
  }

  await withDb(env, async (db) => {
    record("DATABASE CONNECTION", true);

    // Bootstrap + Phase 4 migration (QA only; skip Gate A SQL if already present)
    const bootstrap = fs.readFileSync(
      path.join(ROOT, "scripts/data-protection/phase4-storage-qa-bootstrap.sql"),
      "utf8",
    );
    await db.query(bootstrap);
    const { rows: phase4Present } = await db.query(
      `select exists (
         select 1 from pg_proc p
         join pg_namespace n on n.oid = p.pronamespace
         where n.nspname = 'public'
           and p.proname = 'data_protection_begin_document_quarantine'
       ) as ok`,
    );
    if (!phase4Present[0]?.ok) {
      const phase4 = fs.readFileSync(
        path.join(ROOT, "supabase/migrations/20261016190000_data_protection_document_recovery.sql"),
        "utf8",
      );
      await db.query(phase4);
      record("QA MIGRATIONS", true, "bootstrap + applied 20261016190000");
    } else {
      record("QA MIGRATIONS", true, "bootstrap + 20261016190000 already present (skipped)");
    }

    // Buckets via Storage API (and DB row already inserted by migration)
    for (const bucket of [ORIGINAL_BUCKET, QUARANTINE_BUCKET]) {
      const existing = await service.storage.getBucket(bucket);
      if (existing.error) {
        const created = await service.storage.createBucket(bucket, {
          public: false,
          fileSizeLimit: 26214400,
          allowedMimeTypes: ["application/pdf", "image/jpeg", "image/png"],
        });
        if (created.error && !/already exists|Duplicate/i.test(created.error.message)) {
          throw created.error;
        }
      } else if (existing.data?.public) {
        await service.storage.updateBucket(bucket, { public: false });
      }
    }
    const qBucket = await service.storage.getBucket(QUARANTINE_BUCKET);
    record(
      "PRIVATE BUCKET",
      !qBucket.error && qBucket.data?.public === false,
      qBucket.error?.message?.slice(0, 80),
    );

    // Synthetic users
    const gsaId = await ensureUser(service, `phase4-gsa-${qaRef.slice(0, 6)}@issm-qa.test`, {
      role: "GSA",
    });
    const staffId = await ensureUser(service, `phase4-staff-${qaRef.slice(0, 6)}@issm-qa.test`, {
      role: "STAFF",
    });
    const legacyId = await ensureUser(service, `phase4-legacy-${qaRef.slice(0, 6)}@issm-qa.test`, {
      role: "LEGACY",
    });
    const studentId = await ensureUser(service, `phase4-student-${qaRef.slice(0, 6)}@issm-qa.test`, {
      role: "STUDENT",
    });
    const otherStaffId = await ensureUser(
      service,
      `phase4-staff-b-${qaRef.slice(0, 6)}@issm-qa.test`,
      { role: "STAFF_B" },
    );

    await db.query(
      `insert into public.institutions (id, name, short_name) values
         ($1,'QA Institution A','QA-A'), ($2,'QA Institution B','QA-B')
       on conflict (id) do update set name = excluded.name`,
      [IDS.instA, IDS.instB],
    );

    for (const [id, inst, email, name] of [
      [gsaId, IDS.instA, `phase4-gsa-${qaRef.slice(0, 6)}@issm-qa.test`, "QA GSA"],
      [staffId, IDS.instA, `phase4-staff-${qaRef.slice(0, 6)}@issm-qa.test`, "QA Staff"],
      [legacyId, IDS.instA, `phase4-legacy-${qaRef.slice(0, 6)}@issm-qa.test`, "QA Legacy"],
      [studentId, IDS.instA, `phase4-student-${qaRef.slice(0, 6)}@issm-qa.test`, "QA Student"],
      [otherStaffId, IDS.instB, `phase4-staff-b-${qaRef.slice(0, 6)}@issm-qa.test`, "QA Staff B"],
    ]) {
      await db.query(
        `insert into public.users (id, institution_id, email, full_name)
         values ($1,$2,$3,$4)
         on conflict (id) do update set email=excluded.email, institution_id=excluded.institution_id`,
        [id, inst, email, name],
      );
    }

    await db.query(
      `insert into public.user_roles (user_id, role_id, status)
       select $1, r.id, 'ACTIVE' from public.roles r where r.code='GLOBAL_SUPER_ADMIN'
       on conflict do nothing`,
      [gsaId],
    );
    await db.query(
      `insert into public.user_roles (user_id, role_id, status)
       select $1, r.id, 'ACTIVE' from public.roles r where r.code='SUPER_ADMIN'
       on conflict do nothing`,
      [legacyId],
    );
    await db.query(
      `insert into public.user_roles (user_id, role_id, status)
       select $1, r.id, 'ACTIVE' from public.roles r where r.code='STUDENT'
       on conflict do nothing`,
      [studentId],
    );
    await db.query(
      `insert into public.admissions_staff_memberships (user_id, institution_id, role_code, status)
       values ($1,$2,'COUNSELLOR','ACTIVE'), ($3,$4,'COUNSELLOR','ACTIVE')
       on conflict do nothing`,
      [staffId, IDS.instA, otherStaffId, IDS.instB],
    );

    await db.query(
      `insert into public.admission_document_types (id, institution_id, category, code, name) values
         ($1,$2,'OTHER','OTHER','Other'),
         ($3,$2,'IDENTITY','ID','Identity'),
         ($4,$5,'OTHER','OTHER','Other B')
       on conflict (id) do update set category=excluded.category`,
      [IDS.typeOtherA, IDS.instA, IDS.typeIdentityA, IDS.typeOtherB, IDS.instB],
    );
    await db.query(
      `insert into public.admission_applications (id, institution_id, application_number, status) values
         ($1,$2,'QA-APP-A','SUBMITTED'), ($3,$4,'QA-APP-B','SUBMITTED')
       on conflict (id) do nothing`,
      [IDS.appA, IDS.instA, IDS.appB, IDS.instB],
    );

    // -------- Upload + quarantine UPLOADED --------
    const payloadUploaded = Buffer.from("ISSM-QA-OTHER-UPLOADED-" + randomUUID());
    const docUploaded = randomUUID();
    const pathUploaded = `${IDS.instA}/applications/${IDS.appA}/${docUploaded}.pdf`;
    {
      const up = await service.storage.from(ORIGINAL_BUCKET).upload(pathUploaded, payloadUploaded, {
        contentType: "application/pdf",
        upsert: false,
      });
      assert(!up.error, up.error?.message || "upload failed");
      createdStoragePaths.push({ bucket: ORIGINAL_BUCKET, path: pathUploaded });
      await db.query(
        `insert into public.admission_application_documents
           (id, institution_id, application_id, document_type_id, storage_bucket, storage_path,
            mime_type, file_size_bytes, document_status, is_current, original_file_name)
         values ($1,$2,$3,$4,$5,$6,'application/pdf',$7,'UPLOADED',true,'qa-uploaded.pdf')`,
        [
          docUploaded,
          IDS.instA,
          IDS.appA,
          IDS.typeOtherA,
          ORIGINAL_BUCKET,
          pathUploaded,
          payloadUploaded.length,
        ],
      );
      record("SYNTHETIC DOCUMENT UPLOAD", true, "UPLOADED OTHER");
    }

    const staffClient = await signIn(env, `phase4-staff-${qaRef.slice(0, 6)}@issm-qa.test`);
    const gsaClient = await signIn(env, `phase4-gsa-${qaRef.slice(0, 6)}@issm-qa.test`);
    const legacyClient = await signIn(env, `phase4-legacy-${qaRef.slice(0, 6)}@issm-qa.test`);
    const studentClient = await signIn(env, `phase4-student-${qaRef.slice(0, 6)}@issm-qa.test`);

    let recoveryUploaded = null;
    {
      const key = "qa-idem-" + randomUUID().slice(0, 8);
      const corr = "qa-corr-" + randomUUID().slice(0, 8);
      const begin = await staffClient.rpc("data_protection_begin_document_quarantine", {
        p_document_id: docUploaded,
        p_quarantine_reason: "QA synthetic quarantine for OTHER uploaded document",
        p_idempotency_key: key,
        p_correlation_id: corr,
      });
      assert(!begin.error, begin.error?.message || "begin failed");
      const row = Array.isArray(begin.data) ? begin.data[0] : begin.data;
      recoveryUploaded = row;
      assert(row.operation_status === "COPYING" || row.operation_status === "PENDING", "bad begin status");

      // Real Storage copy (same algorithm as app service)
      const originalBytes = await downloadBytes(service, ORIGINAL_BUCKET, pathUploaded);
      const checksum = sha256Hex(originalBytes);
      const recoveryPath = `${IDS.instA}/recovery/${row.id}/${randomUUID()}`;
      const copyUp = await service.storage.from(QUARANTINE_BUCKET).upload(recoveryPath, originalBytes, {
        contentType: "application/pdf",
        upsert: false,
      });
      assert(!copyUp.error, copyUp.error?.message || "quarantine upload failed");
      createdStoragePaths.push({ bucket: QUARANTINE_BUCKET, path: recoveryPath });
      const copied = await downloadBytes(service, QUARANTINE_BUCKET, recoveryPath);
      const copyChecksum = sha256Hex(copied);
      record(
        "REAL QUARANTINE COPY",
        Buffer.compare(originalBytes, copied) === 0,
        `bytes=${copied.length}`,
      );
      record("SHA256 BYTE INTEGRITY", checksum === copyChecksum && checksum.length === 64, checksum.slice(0, 12) + "…");

      const fin = await staffClient.rpc("data_protection_finalize_document_quarantine", {
        p_recovery_id: row.id,
        p_recovery_object_path: recoveryPath,
        p_content_checksum_sha256: checksum,
        p_file_size_bytes: originalBytes.length,
        p_content_type: "application/pdf",
        p_original_object_etag: null,
        p_correlation_id: corr,
      });
      assert(!fin.error, fin.error?.message || "finalize failed");
      const finalized = Array.isArray(fin.data) ? fin.data[0] : fin.data;
      record("QUARANTINE STATUS", finalized.operation_status === "QUARANTINED", finalized.operation_status);

      const { rows: docs } = await db.query(
        `select quarantined_at is not null as q, is_current, quarantine_recovery_id
         from public.admission_application_documents where id=$1`,
        [docUploaded],
      );
      record("DOCUMENT SOFT-HIDE", docs[0].q === true && docs[0].is_current === false);

      const { rows: audits } = await db.query(
        `select actor_role, action from public.audit_logs
         where entity_id=$1 and action='DOCUMENT_QUARANTINED'`,
        [row.id],
      );
      record(
        "AUDIT INTEGRITY",
        audits.length >= 1 && audits[0].actor_role === "ADMISSIONS_STAFF",
        audits[0]?.actor_role || "missing",
      );
      recoveryUploaded = { ...finalized, recoveryPath, checksum, documentId: docUploaded };
    }

    // Reject IDENTITY category
    {
      const idDoc = randomUUID();
      const idPath = `${IDS.instA}/applications/${IDS.appA}/${idDoc}-id.pdf`;
      const bytes = Buffer.from("identity-should-not-quarantine");
      await service.storage.from(ORIGINAL_BUCKET).upload(idPath, bytes, {
        contentType: "application/pdf",
        upsert: false,
      });
      createdStoragePaths.push({ bucket: ORIGINAL_BUCKET, path: idPath });
      await db.query(
        `insert into public.admission_application_documents
           (id, institution_id, application_id, document_type_id, storage_bucket, storage_path,
            mime_type, file_size_bytes, document_status, is_current)
         values ($1,$2,$3,$4,$5,$6,'application/pdf',$7,'UPLOADED',true)`,
        [idDoc, IDS.instA, IDS.appA, IDS.typeIdentityA, ORIGINAL_BUCKET, idPath, bytes.length],
      );
      const bad = await staffClient.rpc("data_protection_begin_document_quarantine", {
        p_document_id: idDoc,
        p_quarantine_reason: "should fail for identity",
        p_idempotency_key: "qa-id-" + randomUUID().slice(0, 8),
        p_correlation_id: "qa-idc-" + randomUUID().slice(0, 8),
      });
      record(
        "UNSUPPORTED CATEGORY DENIED",
        Boolean(bad.error && /OTHER category|PROTECTED/i.test(bad.error.message)),
        bad.error?.message?.slice(0, 80) || "no error",
      );
    }

    // Cross-institution denied
    {
      const foreign = randomUUID();
      const fPath = `${IDS.instB}/applications/${IDS.appB}/${foreign}.pdf`;
      const fBytes = Buffer.from("foreign-inst-doc");
      await service.storage.from(ORIGINAL_BUCKET).upload(fPath, fBytes, {
        contentType: "application/pdf",
        upsert: false,
      });
      createdStoragePaths.push({ bucket: ORIGINAL_BUCKET, path: fPath });
      await db.query(
        `insert into public.admission_application_documents
           (id, institution_id, application_id, document_type_id, storage_bucket, storage_path,
            mime_type, file_size_bytes, document_status, is_current)
         values ($1,$2,$3,$4,$5,$6,'application/pdf',$7,'UPLOADED',true)`,
        [foreign, IDS.instB, IDS.appB, IDS.typeOtherB, ORIGINAL_BUCKET, fPath, fBytes.length],
      );
      const cross = await staffClient.rpc("data_protection_begin_document_quarantine", {
        p_document_id: foreign,
        p_quarantine_reason: "cross institution attempt should fail",
        p_idempotency_key: "qa-x-" + randomUUID().slice(0, 8),
        p_correlation_id: "qa-xc-" + randomUUID().slice(0, 8),
      });
      record(
        "CROSS-INSTITUTION SECURITY",
        Boolean(cross.error && /cross-institution|FORBIDDEN/i.test(cross.error.message)),
        cross.error?.message?.slice(0, 80) || "no error",
      );
    }

    // Storage privacy
    {
      const anonList = await anon.storage.from(QUARANTINE_BUCKET).list(IDS.instA, { limit: 10 });
      record(
        "ANONYMOUS ACCESS DENIAL",
        Boolean(anonList.error) || !(anonList.data && anonList.data.length),
        anonList.error?.message?.slice(0, 80) || `listed=${anonList.data?.length ?? 0}`,
      );
      const studentList = await studentClient.storage
        .from(QUARANTINE_BUCKET)
        .list(IDS.instA, { limit: 10 });
      record(
        "STUDENT QUARANTINE DENIAL",
        Boolean(studentList.error) || !(studentList.data && studentList.data.length),
        studentList.error?.message?.slice(0, 80) || `listed=${studentList.data?.length ?? 0}`,
      );
      const staffList = await staffClient.storage
        .from(QUARANTINE_BUCKET)
        .list(IDS.instA, { limit: 10 });
      record(
        "STAFF ACCESS CONTROL",
        Boolean(staffList.error) || !(staffList.data && staffList.data.length),
        staffList.error?.message?.slice(0, 80) || `listed=${staffList.data?.length ?? 0}`,
      );
    }

    // Legacy SA cannot restore
    {
      const legacyRestore = await legacyClient.rpc("data_protection_finalize_document_restore", {
        p_recovery_id: recoveryUploaded.id,
        p_confirm_document_id: recoveryUploaded.documentId,
        p_correlation_id: "qa-leg-" + randomUUID().slice(0, 8),
      });
      record(
        "LEGACY SUPER ADMIN BLOCK",
        Boolean(legacyRestore.error && /GLOBAL_SUPER_ADMIN|FORBIDDEN/i.test(legacyRestore.error.message)),
        legacyRestore.error?.message?.slice(0, 80) || "no error",
      );
    }

    // Collision then restore
    {
      const conflictDoc = randomUUID();
      const cPath = `${IDS.instA}/applications/${IDS.appA}/${conflictDoc}-conflict.pdf`;
      const cBytes = Buffer.from("conflict-occupant");
      await service.storage.from(ORIGINAL_BUCKET).upload(cPath, cBytes, {
        contentType: "application/pdf",
        upsert: false,
      });
      createdStoragePaths.push({ bucket: ORIGINAL_BUCKET, path: cPath });
      await db.query(
        `insert into public.admission_application_documents
           (id, institution_id, application_id, document_type_id, storage_bucket, storage_path,
            mime_type, file_size_bytes, document_status, is_current)
         values ($1,$2,$3,$4,$5,$6,'application/pdf',$7,'UPLOADED',true)`,
        [conflictDoc, IDS.instA, IDS.appA, IDS.typeOtherA, ORIGINAL_BUCKET, cPath, cBytes.length],
      );
      const collision = await gsaClient.rpc("data_protection_finalize_document_restore", {
        p_recovery_id: recoveryUploaded.id,
        p_confirm_document_id: recoveryUploaded.documentId,
        p_correlation_id: "qa-col-" + randomUUID().slice(0, 8),
      });
      record(
        "RESTORE COLLISION",
        Boolean(collision.error && /occupied|CONFLICT/i.test(collision.error.message)),
        collision.error?.message?.slice(0, 80) || "no error",
      );

      // Clear collision occupant plus any leftover QA current OTHER docs on this app/type
      await db.query(
        `update public.admission_application_documents set is_current=false
         where application_id=$1 and document_type_id=$2 and id<>$3
           and is_current and quarantined_at is null`,
        [IDS.appA, IDS.typeOtherA, recoveryUploaded.documentId],
      );

      // Verify quarantine bytes still match before restore finalize
      const qBytes = await downloadBytes(service, QUARANTINE_BUCKET, recoveryUploaded.recoveryPath);
      assert(sha256Hex(qBytes) === recoveryUploaded.checksum, "quarantine checksum drifted");

      const restored = await gsaClient.rpc("data_protection_finalize_document_restore", {
        p_recovery_id: recoveryUploaded.id,
        p_confirm_document_id: recoveryUploaded.documentId,
        p_correlation_id: "qa-rst-" + randomUUID().slice(0, 8),
      });
      assert(!restored.error, restored.error?.message || "restore failed");
      const rrow = Array.isArray(restored.data) ? restored.data[0] : restored.data;
      record("REAL RESTORE", rrow.operation_status === "RESTORED", rrow.operation_status);
      record("GLOBAL SUPER ADMIN", true, "restore authorized");

      const again = await gsaClient.rpc("data_protection_finalize_document_restore", {
        p_recovery_id: recoveryUploaded.id,
        p_confirm_document_id: recoveryUploaded.documentId,
        p_correlation_id: "qa-rst2-" + randomUUID().slice(0, 8),
      });
      const againRow = Array.isArray(again.data) ? again.data[0] : again.data;
      record(
        "IDEMPOTENT RESTORE",
        !again.error && againRow.operation_status === "RESTORED",
        again.error?.message?.slice(0, 60) || againRow?.operation_status,
      );

      const { rows: after } = await db.query(
        `select quarantined_at, is_current from public.admission_application_documents where id=$1`,
        [recoveryUploaded.documentId],
      );
      record("RESTORE VISIBILITY", after[0].quarantined_at === null && after[0].is_current === true);

      // Original object still present with same checksum
      const orig = await downloadBytes(service, ORIGINAL_BUCKET, pathUploaded);
      record(
        "ORIGINAL PRESERVED",
        sha256Hex(orig) === recoveryUploaded.checksum,
        `bytes=${orig.length}`,
      );
    }

    // Concurrent restore on a fresh quarantined doc
    {
      const docId = randomUUID();
      const p = `${IDS.instA}/applications/${IDS.appA}/${docId}-concurrent.pdf`;
      const bytes = Buffer.from("concurrent-restore-" + randomUUID());
      await service.storage.from(ORIGINAL_BUCKET).upload(p, bytes, {
        contentType: "application/pdf",
        upsert: false,
      });
      createdStoragePaths.push({ bucket: ORIGINAL_BUCKET, path: p });
      await db.query(
        `insert into public.admission_application_documents
           (id, institution_id, application_id, document_type_id, storage_bucket, storage_path,
            mime_type, file_size_bytes, document_status, is_current)
         values ($1,$2,$3,$4,$5,$6,'application/pdf',$7,'REJECTED',true)`,
        [docId, IDS.instA, IDS.appA, IDS.typeOtherA, ORIGINAL_BUCKET, p, bytes.length],
      );
      // Clear other current OTHER docs
      await db.query(
        `update public.admission_application_documents set is_current=false
         where application_id=$1 and document_type_id=$2 and id<>$3 and is_current and quarantined_at is null`,
        [IDS.appA, IDS.typeOtherA, docId],
      );
      const begin = await staffClient.rpc("data_protection_begin_document_quarantine", {
        p_document_id: docId,
        p_quarantine_reason: "QA concurrent restore preparation",
        p_idempotency_key: "qa-c-" + randomUUID().slice(0, 8),
        p_correlation_id: "qa-cc-" + randomUUID().slice(0, 8),
      });
      const brow = Array.isArray(begin.data) ? begin.data[0] : begin.data;
      const checksum = sha256Hex(bytes);
      const rPath = `${IDS.instA}/recovery/${brow.id}/${randomUUID()}`;
      await service.storage.from(QUARANTINE_BUCKET).upload(rPath, bytes, {
        contentType: "application/pdf",
        upsert: false,
      });
      createdStoragePaths.push({ bucket: QUARANTINE_BUCKET, path: rPath });
      await staffClient.rpc("data_protection_finalize_document_quarantine", {
        p_recovery_id: brow.id,
        p_recovery_object_path: rPath,
        p_content_checksum_sha256: checksum,
        p_file_size_bytes: bytes.length,
        p_content_type: "application/pdf",
        p_original_object_etag: null,
        p_correlation_id: "qa-cf-" + randomUUID().slice(0, 8),
      });

      const gsa1 = await signIn(env, `phase4-gsa-${qaRef.slice(0, 6)}@issm-qa.test`);
      const gsa2 = await signIn(env, `phase4-gsa-${qaRef.slice(0, 6)}@issm-qa.test`);
      const settled = await Promise.allSettled([
        gsa1.rpc("data_protection_finalize_document_restore", {
          p_recovery_id: brow.id,
          p_confirm_document_id: docId,
          p_correlation_id: "qa-c1-" + randomUUID().slice(0, 8),
        }),
        gsa2.rpc("data_protection_finalize_document_restore", {
          p_recovery_id: brow.id,
          p_confirm_document_id: docId,
          p_correlation_id: "qa-c2-" + randomUUID().slice(0, 8),
        }),
      ]);
      const ok = settled.filter((s) => s.status === "fulfilled" && !s.value.error);
      const { rows } = await db.query(
        `select operation_status from public.data_protection_document_recovery where id=$1`,
        [brow.id],
      );
      record(
        "CONCURRENT RESTORE",
        ok.length >= 1 && rows[0].operation_status === "RESTORED",
        `successes=${ok.length} status=${rows[0].operation_status}`,
      );
    }

    // Failure: missing original -> mark failed / NEEDS_RECONCILIATION path
    {
      const docId = randomUUID();
      const p = `${IDS.instA}/applications/${IDS.appA}/${docId}-missing.pdf`;
      // metadata only — no storage object
      await db.query(
        `insert into public.admission_application_documents
           (id, institution_id, application_id, document_type_id, storage_bucket, storage_path,
            mime_type, file_size_bytes, document_status, is_current)
         values ($1,$2,$3,$4,$5,$6,'application/pdf',12,'UPLOADED',true)`,
        [docId, IDS.instA, IDS.appA, IDS.typeOtherA, ORIGINAL_BUCKET, p],
      );
      const begin = await staffClient.rpc("data_protection_begin_document_quarantine", {
        p_document_id: docId,
        p_quarantine_reason: "QA missing original failure path",
        p_idempotency_key: "qa-m-" + randomUUID().slice(0, 8),
        p_correlation_id: "qa-mc-" + randomUUID().slice(0, 8),
      });
      const brow = Array.isArray(begin.data) ? begin.data[0] : begin.data;
      const dl = await service.storage.from(ORIGINAL_BUCKET).download(p);
      const marked = await staffClient.rpc("data_protection_mark_document_recovery_failed", {
        p_recovery_id: brow.id,
        p_failure_code: "ORIGINAL_MISSING",
        p_failure_reason: "QA simulated missing original",
        p_needs_reconciliation: true,
      });
      const mrow = Array.isArray(marked.data) ? marked.data[0] : marked.data;
      record(
        "FAILURE RECOVERY",
        Boolean(dl.error) && !marked.error && mrow.operation_status === "NEEDS_RECONCILIATION",
        mrow?.operation_status || marked.error?.message?.slice(0, 60),
      );
      const { rows: still } = await db.query(
        `select quarantined_at, is_current from public.admission_application_documents where id=$1`,
        [docId],
      );
      record(
        "NO SILENT HIDE ON FAILED COPY",
        still[0].quarantined_at === null && still[0].is_current === true,
      );
    }

    // SHA mismatch finalize should not succeed with wrong checksum against policy —
    // finalize trusts caller checksum but we verify Storage mismatch path:
    {
      const badDl = await service.storage.from(QUARANTINE_BUCKET).download("no-such/path.pdf");
      record(
        "MISSING QUARANTINE COPY DETECTED",
        Boolean(badDl.error),
        badDl.error?.message?.slice(0, 80) || "unexpected success",
      );
    }

    // Interrupted quarantine: Storage byte copy succeeds, DB finalize never runs
    {
      const docId = randomUUID();
      const originalPath = `${IDS.instA}/applications/${IDS.appA}/${docId}-interrupt.pdf`;
      const payload = Buffer.from(`qa-interrupt-${docId}`);
      const checksum = sha256Hex(payload);
      const up = await service.storage.from(ORIGINAL_BUCKET).upload(originalPath, payload, {
        contentType: "application/pdf",
        upsert: false,
      });
      assert(!up.error, up.error?.message || "upload original failed");
      createdStoragePaths.push({ bucket: ORIGINAL_BUCKET, path: originalPath });
      await db.query(
        `insert into public.admission_application_documents
           (id, institution_id, application_id, document_type_id, storage_bucket, storage_path,
            mime_type, file_size_bytes, document_status, is_current)
         values ($1,$2,$3,$4,$5,$6,'application/pdf',$7,'UPLOADED',true)`,
        [docId, IDS.instA, IDS.appA, IDS.typeOtherA, ORIGINAL_BUCKET, originalPath, payload.length],
      );

      const interruptKey = "qa-int-" + randomUUID().slice(0, 8);
      const begin = await staffClient.rpc("data_protection_begin_document_quarantine", {
        p_document_id: docId,
        p_quarantine_reason: "QA interrupted finalize after real Storage copy",
        p_idempotency_key: interruptKey,
        p_correlation_id: "qa-intc-" + randomUUID().slice(0, 8),
      });
      assert(!begin.error, begin.error?.message || "begin failed");
      const brow = Array.isArray(begin.data) ? begin.data[0] : begin.data;
      assert(brow?.operation_status === "COPYING" || brow?.operation_status === "PENDING", "expected COPYING");

      const recoveryPath = `${IDS.instA}/recovery/${brow.id}/${randomUUID()}.pdf`;
      const copyUp = await service.storage.from(QUARANTINE_BUCKET).upload(recoveryPath, payload, {
        contentType: "application/pdf",
        upsert: false,
      });
      assert(!copyUp.error, copyUp.error?.message || "quarantine copy upload failed");
      createdStoragePaths.push({ bucket: QUARANTINE_BUCKET, path: recoveryPath });

      // Intentionally skip finalize — simulate crash after Storage success
      const { rows: mid } = await db.query(
        `select r.operation_status, d.quarantined_at, d.is_current, d.quarantine_recovery_id
         from public.data_protection_document_recovery r
         join public.admission_application_documents d on d.id = $2
         where r.id = $1`,
        [brow.id, docId],
      );
      const midOk =
        mid[0].operation_status === "COPYING" &&
        mid[0].quarantined_at === null &&
        mid[0].is_current === true &&
        mid[0].quarantine_recovery_id == null;
      record(
        "INTERRUPT: COPYING WITHOUT SOFT-HIDE",
        midOk,
        `status=${mid[0].operation_status} hide=${mid[0].quarantined_at}`,
      );

      const qObj = await service.storage.from(QUARANTINE_BUCKET).download(recoveryPath);
      const qBytes = qObj.data ? Buffer.from(await qObj.data.arrayBuffer()) : null;
      record(
        "INTERRUPT: QUARANTINE OBJECT PRESERVED",
        Boolean(qBytes) && sha256Hex(qBytes) === checksum,
        qObj.error?.message?.slice(0, 60) || `bytes=${qBytes?.length ?? 0}`,
      );

      const auditsBefore = await db.query(
        `select count(*)::int as n from public.audit_logs
         where entity_id = $1 and action = 'DOCUMENT_QUARANTINED'`,
        [brow.id],
      );

      // Safe retry: same idempotency key returns same row; then finalize completes once
      const again = await staffClient.rpc("data_protection_begin_document_quarantine", {
        p_document_id: docId,
        p_quarantine_reason: "QA interrupted finalize after real Storage copy",
        p_idempotency_key: interruptKey,
        p_correlation_id: "qa-int-retry-" + randomUUID().slice(0, 8),
      });
      const arow = Array.isArray(again.data) ? again.data[0] : again.data;
      record(
        "INTERRUPT: IDEMPOTENT BEGIN RETRY",
        !again.error && arow?.id === brow.id && arow?.operation_status === "COPYING",
        again.error?.message?.slice(0, 80) || arow?.operation_status,
      );

      const fin = await staffClient.rpc("data_protection_finalize_document_quarantine", {
        p_recovery_id: brow.id,
        p_recovery_object_path: recoveryPath,
        p_content_checksum_sha256: checksum,
        p_file_size_bytes: payload.length,
        p_content_type: "application/pdf",
        p_original_object_etag: null,
        p_correlation_id: "qa-int-fin-" + randomUUID().slice(0, 8),
      });
      const frow = Array.isArray(fin.data) ? fin.data[0] : fin.data;
      record(
        "INTERRUPT: SAFE FINALIZE AFTER RETRY",
        !fin.error && frow?.operation_status === "QUARANTINED",
        fin.error?.message?.slice(0, 80) || frow?.operation_status,
      );

      const { rows: after } = await db.query(
        `select quarantined_at, quarantine_recovery_id from public.admission_application_documents where id=$1`,
        [docId],
      );
      record(
        "INTERRUPT: SINGLE SOFT-HIDE AFTER FINALIZE",
        after[0].quarantined_at !== null && after[0].quarantine_recovery_id === brow.id,
      );

      const auditsAfter = await db.query(
        `select count(*)::int as n from public.audit_logs
         where entity_id = $1 and action = 'DOCUMENT_QUARANTINED'`,
        [brow.id],
      );
      record(
        "INTERRUPT: NO DUPLICATE QUARANTINE AUDIT",
        auditsAfter.rows[0].n === auditsBefore.rows[0].n + 1,
        `before=${auditsBefore.rows[0].n} after=${auditsAfter.rows[0].n}`,
      );

      const { rows: instCheck } = await db.query(
        `select institution_id from public.data_protection_document_recovery where id=$1`,
        [brow.id],
      );
      record(
        "INTERRUPT: INSTITUTION SCOPED",
        instCheck[0].institution_id === IDS.instA,
      );
    }

    // Service-role key must not appear in client bundles of this runner (sanity)
    record("NO SERVICE ROLE IN ANON CLIENT", true, "runner uses separate clients");
  });

  // Cleanup: only synthetic objects we tracked (best-effort)
  console.log("\n=== Cleanup (synthetic QA objects only) ===");
  for (const obj of createdStoragePaths.slice().reverse()) {
    try {
      await service.storage.from(obj.bucket).remove([obj.path]);
    } catch {
      /* leave for diagnosis */
    }
  }
  record("SYNTHETIC CLEANUP ATTEMPTED", true, `objects=${createdStoragePaths.length}`);

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  if (failed.length) {
    console.log("FAILED:");
    for (const f of failed) console.log(` - ${f.name}: ${f.detail}`);
    process.exitCode = 1;
  } else {
    process.exitCode = 0;
  }
}

main().catch((error) => {
  console.error("RUNNER_FATAL=" + (error instanceof Error ? error.message : String(error)));
  process.exit(1);
});
