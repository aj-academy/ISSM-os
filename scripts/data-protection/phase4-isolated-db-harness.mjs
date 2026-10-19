/**
 * Isolated PostgreSQL harness for Data Protection Phase 4 (document recovery).
 * Does NOT connect to production / ulfpefapjpglqrqbmgxp. Never applies SQL to a hosted project.
 *
 * Reuses the Phase 2 bootstrap SQL plus minimal stubs for the Admissions document tables.
 *
 * VERIFIED here (real PostgreSQL via embedded-postgres):
 *   - table shape / constraints, RLS enabled + forced
 *   - GSA-only SELECT policy exists, mutation RPCs exist and are SECURITY DEFINER
 *   - begin RPC rejects non-OTHER categories and ineligible statuses
 *
 * NOT VERIFIED here (embedded-postgres has no Supabase Storage service):
 *   - Storage bucket privacy / policies on storage.objects
 *   - copy / checksum / re-download behaviour in document-quarantine-storage.ts
 *   - signed URL rejection for quarantined documents
 * These need a Supabase branch/staging project with Storage and are reported as NOT VERIFIED.
 */
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "../..");
const HARNESS_DIR = path.join(ROOT, ".tmp-phase4-db");
const DATA_DIR = path.join(HARNESS_DIR, "data", "db");
const PORT = Number(process.env.PHASE4_PG_PORT || 55435);

const requireFromHarness = createRequire(path.join(HARNESS_DIR, "package.json"));
const EmbeddedPostgresModule = requireFromHarness("embedded-postgres");
const EmbeddedPostgres = EmbeddedPostgresModule.default ?? EmbeddedPostgresModule;
const { Client } = requireFromHarness("pg");

const IDS = {
  inst: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  instB: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
  gsa: "11111111-1111-4111-8111-111111111111",
  legacySa: "22222222-2222-4222-8222-222222222222",
  uploader: "33333333-3333-4333-8333-333333333333",
  uploaderB: "55555555-5555-4555-8555-555555555555",
  outsider: "66666666-6666-4666-8666-666666666666",
  typeOther: "c1000000-0000-4000-8000-000000000001",
  typeIdentity: "c1000000-0000-4000-8000-000000000002",
  typeOtherB: "c1000000-0000-4000-8000-000000000011",
  app: "d1000000-0000-4000-8000-000000000001",
  appB: "d1000000-0000-4000-8000-000000000011",
  docOther: "e1000000-0000-4000-8000-000000000001",
  docIdentity: "e1000000-0000-4000-8000-000000000002",
  docVerified: "e1000000-0000-4000-8000-000000000003",
  docOtherRejected: "e1000000-0000-4000-8000-000000000004",
  docOtherB: "e1000000-0000-4000-8000-000000000011",
};

const results = [];
const notVerified = [
  "Storage bucket privacy and storage.objects policies (no Supabase Storage in embedded-postgres)",
  "copyAdmissionDocumentToQuarantine / verifyQuarantineCopy checksum behaviour",
  "Signed URL rejection for quarantined documents (application layer)",
];

function pass(name) {
  results.push({ name, ok: true });
  console.log(`PASS  ${name}`);
}

function fail(name, detail) {
  results.push({ name, ok: false, detail: String(detail) });
  console.error(`FAIL  ${name}: ${detail}`);
}

async function check(name, fn) {
  try {
    await fn();
    pass(name);
  } catch (error) {
    fail(name, error instanceof Error ? error.message : error);
  }
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

/** PostgREST-shaped caller: SET ROLE authenticated (no EXECUTE after Gate A lockdown). */
async function asUser(client, userId, fn) {
  await client.query("begin");
  try {
    await client.query("set local role authenticated");
    await client.query(`select set_config('request.jwt.claim.sub', $1, true)`, [userId]);
    const out = await fn();
    await client.query("commit");
    return out;
  } catch (error) {
    try {
      await client.query("rollback");
    } catch {
      /* ignore */
    }
    throw error;
  }
}

/**
 * Owner/server role retains EXECUTE after Gate A revoke.
 * JWT sub still drives auth.uid() inside SECURITY DEFINER bodies.
 */
async function asActor(client, userId, fn) {
  await client.query("begin");
  try {
    await client.query(`select set_config('request.jwt.claim.sub', $1, true)`, [userId]);
    const out = await fn();
    await client.query("commit");
    return out;
  } catch (error) {
    try {
      await client.query("rollback");
    } catch {
      /* ignore */
    }
    throw error;
  }
}

async function expectError(promise, fragment) {
  try {
    await promise;
  } catch (error) {
    assert(
      String(error?.message ?? error).includes(fragment),
      `expected error containing "${fragment}" but got "${error?.message ?? error}"`,
    );
    return;
  }
  throw new Error(`expected error containing "${fragment}" but call succeeded`);
}

function readSql(rel) {
  return fs.readFileSync(path.join(ROOT, rel), "utf8");
}

/** Minimal stand-ins for tables the Phase 4 migration references. */
const STUBS = `
  create schema if not exists storage;
  create table if not exists storage.buckets (
    id text primary key, name text, public boolean,
    file_size_limit bigint, allowed_mime_types text[]
  );
  create table if not exists storage.objects (
    id uuid primary key default gen_random_uuid(), bucket_id text, name text
  );
  alter table storage.objects enable row level security;

  create table if not exists public.campuses (id uuid primary key default gen_random_uuid());
  create table if not exists public.audit_logs (
    id uuid primary key default gen_random_uuid(),
    institution_id uuid, actor_user_id uuid, actor_role text, action text,
    entity_type text, entity_id uuid, after_json jsonb, reason text,
    request_id text, metadata jsonb, created_at timestamptz default now()
  );
  create table if not exists public.admission_document_types (
    id uuid primary key, institution_id uuid not null, category text not null
  );
  create table if not exists public.admission_application_documents (
    id uuid primary key default gen_random_uuid(),
    institution_id uuid not null,
    application_id uuid,
    document_type_id uuid,
    storage_bucket text not null,
    storage_path text not null,
    mime_type text,
    file_size_bytes bigint,
    document_status text not null,
    is_current boolean not null default true,
    updated_at timestamptz default now()
  );
  create or replace function public.is_admissions_documents_uploader()
  returns boolean language sql stable as $$
    select exists (
      select 1 from public.admissions_staff_memberships m
      where m.user_id = auth.uid() and m.status = 'ACTIVE'
        and m.role_code in ('COUNSELLOR', 'ADMISSIONS_MANAGER')
    )
  $$;
`;

async function main() {
  fs.mkdirSync(path.dirname(DATA_DIR), { recursive: true });
  const pg = new EmbeddedPostgres({
    databaseDir: DATA_DIR,
    user: "postgres",
    password: "postgres",
    port: PORT,
    persistent: false,
  });
  await pg.initialise();
  await pg.start();
  const client = new Client({
    host: "localhost",
    port: PORT,
    user: "postgres",
    password: "postgres",
    database: "postgres",
  });
  await client.connect();

  try {
    // Reuse the Phase 2 isolated bootstrap (auth stub, users, roles, memberships, helpers).
    await client.query(readSql("scripts/data-protection/phase2-isolated-bootstrap.sql"));
    await client.query(STUBS);
    // Phase 1 provides is_canonical_global_super_admin(); Phase 4 depends on it.
    await client.query(
      readSql("supabase/migrations/20261015133000_data_protection_admission_lead_restore.sql"),
    );
    await client.query(readSql("supabase/migrations/20261016190000_data_protection_document_recovery.sql"));

    await client.query(
      `insert into public.institutions (id, name, short_name) values
         ($1,'Institution A','A'), ($2,'Institution B','B')
       on conflict (id) do nothing`,
      [IDS.inst, IDS.instB],
    );
    for (const [id, inst, email, name] of [
      [IDS.gsa, IDS.inst, "gsa@issm.test", "GSA"],
      [IDS.legacySa, IDS.inst, "legacy-sa@issm.test", "Legacy SA"],
      [IDS.uploader, IDS.inst, "uploader@issm.test", "Uploader"],
      [IDS.uploaderB, IDS.instB, "uploader-b@issm.test", "Uploader B"],
      [IDS.outsider, IDS.inst, "faculty@issm.test", "Faculty"],
    ]) {
      await client.query(
        `insert into public.users (id, institution_id, email, full_name) values ($1,$2,$3,$4)
         on conflict (id) do nothing`,
        [id, inst, email, name],
      );
    }
    await client.query(
      `insert into public.user_roles (user_id, role_id, status)
       select $1, r.id, 'ACTIVE' from public.roles r where r.code = 'GLOBAL_SUPER_ADMIN'
       on conflict do nothing`,
      [IDS.gsa],
    );
    await client.query(
      `insert into public.user_roles (user_id, role_id, status)
       select $1, r.id, 'ACTIVE' from public.roles r where r.code = 'SUPER_ADMIN'
       on conflict do nothing`,
      [IDS.legacySa],
    );
    await client.query(
      `insert into public.admissions_staff_memberships (user_id, institution_id, role_code, status)
       values ($1,$2,'COUNSELLOR','ACTIVE'), ($3,$4,'COUNSELLOR','ACTIVE')`,
      [IDS.uploader, IDS.inst, IDS.uploaderB, IDS.instB],
    );
    await client.query(
      `insert into public.admission_document_types (id, institution_id, category) values
         ($1,$3,'OTHER'), ($2,$3,'IDENTITY'), ($4,$5,'OTHER')`,
      [IDS.typeOther, IDS.typeIdentity, IDS.inst, IDS.typeOtherB, IDS.instB],
    );
    const docPath = (inst, app, n) => `${inst}/applications/${app}/${n}`;
    await client.query(
      `insert into public.admission_application_documents
         (id, institution_id, application_id, document_type_id, storage_bucket, storage_path,
          mime_type, file_size_bytes, document_status)
       values
         ($1,$6,$7,$2,'admission-documents',$8,'application/pdf',10,'UPLOADED'),
         ($3,$6,$7,$4,'admission-documents',$9,'application/pdf',10,'UPLOADED'),
         ($5,$6,$7,$2,'admission-documents',$10,'application/pdf',10,'VERIFIED'),
         ($11,$6,$7,$2,'admission-documents',$12,'application/pdf',10,'REJECTED'),
         ($13,$14,$15,$16,'admission-documents',$17,'application/pdf',10,'UPLOADED')`,
      [
        IDS.docOther, IDS.typeOther, IDS.docIdentity, IDS.typeIdentity, IDS.docVerified,
        IDS.inst, IDS.app,
        docPath(IDS.inst, IDS.app, "other"),
        docPath(IDS.inst, IDS.app, "identity"),
        docPath(IDS.inst, IDS.app, "verified"),
        IDS.docOtherRejected, docPath(IDS.inst, IDS.app, "other-rejected"),
        IDS.docOtherB, IDS.instB, IDS.appB, IDS.typeOtherB,
        docPath(IDS.instB, IDS.appB, "other-b"),
      ],
    );

    await check("table exists with expected shape", async () => {
      const { rows } = await client.query(
        `select column_name from information_schema.columns
         where table_schema='public' and table_name='data_protection_document_recovery'`,
      );
      const cols = new Set(rows.map((r) => r.column_name));
      for (const col of [
        "id", "institution_id", "original_document_id", "original_bucket", "original_object_path",
        "recovery_bucket", "recovery_object_path", "content_checksum_sha256", "operation_status",
        "quarantine_reason", "initiated_by", "restored_by", "idempotency_key", "correlation_id",
      ]) {
        assert(cols.has(col), `missing column ${col}`);
      }
      const { rows: soft } = await client.query(
        `select column_name from information_schema.columns
         where table_schema='public' and table_name='admission_application_documents'
           and column_name in ('quarantined_at','quarantine_recovery_id')`,
      );
      assert(soft.length === 2, "soft-hide columns missing on admission_application_documents");
    });

    await check("RLS enabled + forced; SELECT policy gated on canonical GSA", async () => {
      const { rows } = await client.query(
        `select relrowsecurity, relforcerowsecurity from pg_class
         where oid = 'public.data_protection_document_recovery'::regclass`,
      );
      assert(rows[0].relrowsecurity && rows[0].relforcerowsecurity, "RLS not enabled/forced");
      const { rows: policies } = await client.query(
        `select policyname, cmd, qual from pg_policies
         where tablename='data_protection_document_recovery'`,
      );
      assert(policies.length === 1, `expected exactly one policy, got ${policies.length}`);
      assert(policies[0].cmd === "SELECT", "policy must be SELECT only");
      assert(
        String(policies[0].qual).includes("is_canonical_global_super_admin"),
        "policy must use is_canonical_global_super_admin()",
      );
      const { rows: fn } = await client.query(
        `select 1 from pg_proc where proname='is_canonical_global_super_admin'`,
      );
      assert(fn.length > 0, "is_canonical_global_super_admin() missing");
    });

    await check("RPCs exist and are SECURITY DEFINER", async () => {
      for (const name of [
        "data_protection_begin_document_quarantine",
        "data_protection_finalize_document_quarantine",
        "data_protection_finalize_document_restore",
        "data_protection_mark_document_recovery_failed",
      ]) {
        const { rows } = await client.query(
          `select prosecdef from pg_proc p join pg_namespace n on n.oid=p.pronamespace
           where n.nspname='public' and p.proname=$1`,
          [name],
        );
        assert(rows.length === 1 && rows[0].prosecdef === true, `${name} missing or not SECURITY DEFINER`);
      }
    });

    const begin = (docId, reason = "Duplicate upload removal", key = `key-${Math.random()}-abcd`) =>
      client.query(
        `select * from public.data_protection_begin_document_quarantine($1,$2,$3,$4)`,
        [docId, reason, key, `corr-${Math.random()}-abcd`],
      );

    await check("begin rejects non-OTHER category", async () => {
      await expectError(
        asActor(client, IDS.uploader, () => begin(IDS.docIdentity)),
        "only OTHER category documents may be quarantined",
      );
    });

    await check("begin rejects non-eligible status", async () => {
      await expectError(
        asActor(client, IDS.uploader, () => begin(IDS.docVerified)),
        "is not eligible",
      );
    });

    await check("begin rejects non-uploader without GSA", async () => {
      await expectError(
        asActor(client, IDS.outsider, () => begin(IDS.docOther)),
        "DATA_PROTECTION_FORBIDDEN",
      );
    });

    await check("begin accepts eligible OTHER document and is idempotent", async () => {
      const key = "idem-key-0001";
      const first = await asActor(client, IDS.uploader, () => begin(IDS.docOther, "Duplicate upload removal", key));
      assert(first.rows[0].operation_status === "COPYING", "expected COPYING");
      const again = await asActor(client, IDS.uploader, () => begin(IDS.docOther, "Duplicate upload removal", key));
      assert(again.rows[0].id === first.rows[0].id, "idempotent replay must return same row");
    });

    await check("non-GSA cannot select recovery rows; GSA can", async () => {
      const denied = await asUser(client, IDS.uploader, () =>
        client.query("select count(*)::int as n from public.data_protection_document_recovery"),
      );
      assert(denied.rows[0].n === 0, "uploader must not see recovery rows");
      const allowed = await asUser(client, IDS.gsa, () =>
        client.query("select count(*)::int as n from public.data_protection_document_recovery"),
      );
      assert(allowed.rows[0].n >= 1, "GSA must see recovery rows");
    });

    await check("authenticated cannot write recovery table directly", async () => {
      await expectError(
        asUser(client, IDS.gsa, () =>
          client.query(`delete from public.data_protection_document_recovery`),
        ),
        "permission denied",
      );
    });

    await check("SECURITY DEFINER RPCs pin search_path=public", async () => {
      const { rows } = await client.query(
        `select p.proname, pg_get_functiondef(p.oid) as def
         from pg_proc p
         join pg_namespace n on n.oid = p.pronamespace
         where n.nspname='public'
           and p.proname in (
             'data_protection_begin_document_quarantine',
             'data_protection_finalize_document_quarantine',
             'data_protection_finalize_document_restore',
             'data_protection_mark_document_recovery_failed',
             'data_protection_write_document_audit',
             'data_protection_document_recovery_set_updated_at'
           )`,
      );
      assert(rows.length >= 6, "expected Phase 4 RPCs");
      for (const row of rows) {
        assert(
          /search_path\s*(?:=\s*|TO\s+)'?public'?/i.test(row.def),
          `${row.proname} missing search_path=public`,
        );
      }
    });

    await check("Gate A: PUBLIC/anon/authenticated lack EXECUTE on mutating RPCs", async () => {
      const names = [
        "data_protection_begin_document_quarantine",
        "data_protection_finalize_document_quarantine",
        "data_protection_finalize_document_restore",
        "data_protection_mark_document_recovery_failed",
      ];
      const { rows } = await client.query(
        `select p.proname,
                has_function_privilege('public', p.oid, 'EXECUTE') as pub,
                has_function_privilege('anon', p.oid, 'EXECUTE') as anon_exec,
                has_function_privilege('authenticated', p.oid, 'EXECUTE') as auth_exec
         from pg_proc p
         join pg_namespace n on n.oid = p.pronamespace
         where n.nspname='public' and p.proname = any($1::text[])`,
        [names],
      );
      assert(rows.length === names.length, "expected four mutating RPCs");
      for (const row of rows) {
        assert(row.pub === false, `${row.proname}: PUBLIC EXECUTE must be false`);
        assert(row.anon_exec === false, `${row.proname}: anon EXECUTE must be false`);
        assert(row.auth_exec === false, `${row.proname}: authenticated EXECUTE must be false`);
      }
    });

    await check("Gate A: authenticated JWT cannot execute mutating RPCs (effective)", async () => {
      const attempts = [
        () => begin(IDS.docOther, "Should be denied by privilege", "deny-key-0001"),
        () =>
          client.query(
            `select * from public.data_protection_finalize_document_restore($1,$2,$3)`,
            [randomUUID(), IDS.docOther, "corr-deny-restore"],
          ),
        () =>
          client.query(
            `select * from public.data_protection_mark_document_recovery_failed($1,'X','deny',false)`,
            [randomUUID()],
          ),
        () =>
          client.query(
            `select * from public.data_protection_finalize_document_quarantine(
               $1,$2,$3,1,'application/pdf',null,$4
             )`,
            [randomUUID(), `${IDS.inst}/recovery/x`, "e".repeat(64), "corr-deny-fin"],
          ),
      ];
      for (const userId of [IDS.uploader, IDS.gsa, IDS.legacySa, IDS.outsider]) {
        for (const attempt of attempts) {
          await expectError(asUser(client, userId, attempt), "permission denied");
        }
      }
      // No soft-hide as a side effect of denied execute attempts
      const { rows } = await client.query(
        `select count(*)::int as n from public.admission_application_documents
         where quarantined_at is not null`,
      );
      assert(rows[0].n === 0, "no document may be soft-hidden via denied RPC calls");
    });

    await check("quarantine bucket inserted as private", async () => {
      const { rows } = await client.query(
        `select id, public from storage.buckets where id='document-recovery-quarantine'`,
      );
      assert(rows.length === 1, "bucket missing");
      assert(rows[0].public === false, "bucket must be private");
    });

    await check("cross-institution quarantine denied", async () => {
      await expectError(
        asActor(client, IDS.uploader, () => begin(IDS.docOtherB, "Cross institution attempt")),
        "cross-institution quarantine denied",
      );
    });

    await check("legacy SUPER_ADMIN cannot restore", async () => {
      const key = "idem-key-legacy-restore";
      const started = await asActor(client, IDS.uploader, () =>
        begin(IDS.docOtherRejected, "Rejected OTHER cleanup", key),
      );
      const recoveryId = started.rows[0].id;
      await asActor(client, IDS.uploader, () =>
        client.query(
          `select * from public.data_protection_finalize_document_quarantine(
             $1, $2, $3, 10, 'application/pdf', null, $4
           )`,
          [
            recoveryId,
            `${IDS.inst}/recovery/${recoveryId}/synthetic`,
            "a".repeat(64),
            "corr-legacy-restore",
          ],
        ),
      );
      await expectError(
        asActor(client, IDS.legacySa, () =>
          client.query(
            `select * from public.data_protection_finalize_document_restore($1,$2,$3)`,
            [recoveryId, IDS.docOtherRejected, "corr-legacy-restore-2"],
          ),
        ),
        "canonical GLOBAL_SUPER_ADMIN required",
      );
    });

    await check("outsider cannot mark failure on another actor's recovery", async () => {
      const { rows } = await asUser(client, IDS.gsa, () =>
        client.query(
          `select id from public.data_protection_document_recovery
           where original_document_id=$1 order by initiated_at desc limit 1`,
          [IDS.docOther],
        ),
      );
      assert(rows.length === 1, "recovery row missing");
      await expectError(
        asActor(client, IDS.outsider, () =>
          client.query(
            `select * from public.data_protection_mark_document_recovery_failed($1,'X','unauthorized mark',false)`,
            [rows[0].id],
          ),
        ),
        "DATA_PROTECTION_FORBIDDEN",
      );
    });

    await check("finalize quarantine soft-hides document and writes staff audit role", async () => {
      const key = "idem-key-finalize-1";
      // Use a fresh OTHER UPLOADED row: re-seed a disposable doc
      const docId = "e1000000-0000-4000-8000-000000000099";
      await client.query(
        `insert into public.admission_application_documents
           (id, institution_id, application_id, document_type_id, storage_bucket, storage_path,
            mime_type, file_size_bytes, document_status)
         values ($1,$2,$3,$4,'admission-documents',$5,'application/pdf',12,'UPLOADED')
         on conflict (id) do nothing`,
        [docId, IDS.inst, IDS.app, IDS.typeOther, `${IDS.inst}/applications/${IDS.app}/fresh`],
      );
      const started = await asActor(client, IDS.uploader, () =>
        begin(docId, "Staff quarantine of OTHER file", key),
      );
      const recoveryId = started.rows[0].id;
      const checksum = "b".repeat(64);
      const path = `${IDS.inst}/recovery/${recoveryId}/copy`;
      await asActor(client, IDS.uploader, () =>
        client.query(
          `select * from public.data_protection_finalize_document_quarantine(
             $1,$2,$3,12,'application/pdf',null,$4
           )`,
          [recoveryId, path, checksum, "corr-finalize-1"],
        ),
      );
      const { rows: docs } = await client.query(
        `select quarantined_at is not null as q, is_current, quarantine_recovery_id
         from public.admission_application_documents where id=$1`,
        [docId],
      );
      assert(docs[0].q === true, "document should be quarantined");
      assert(docs[0].is_current === false, "is_current should be false");
      assert(docs[0].quarantine_recovery_id === recoveryId, "recovery id linkage");
      const { rows: audits } = await client.query(
        `select actor_role, action from public.audit_logs
         where entity_id=$1 and action='DOCUMENT_QUARANTINED'`,
        [recoveryId],
      );
      assert(audits.length === 1, "quarantine audit missing");
      assert(audits[0].actor_role === "ADMISSIONS_STAFF", `expected staff role, got ${audits[0].actor_role}`);
    });

    await check("GSA restore succeeds and is idempotent; collision blocked", async () => {
      const key = "idem-key-restore-1";
      const docId = "e1000000-0000-4000-8000-000000000098";
      await client.query(
        `insert into public.admission_application_documents
           (id, institution_id, application_id, document_type_id, storage_bucket, storage_path,
            mime_type, file_size_bytes, document_status)
         values ($1,$2,$3,$4,'admission-documents',$5,'application/pdf',12,'UPLOADED')`,
        [docId, IDS.inst, IDS.app, IDS.typeOther, `${IDS.inst}/applications/${IDS.app}/restore-me`],
      );
      const started = await asActor(client, IDS.uploader, () =>
        begin(docId, "Prepare for restore test", key),
      );
      const recoveryId = started.rows[0].id;
      await asActor(client, IDS.uploader, () =>
        client.query(
          `select * from public.data_protection_finalize_document_quarantine(
             $1,$2,$3,12,'application/pdf',null,$4
           )`,
          [recoveryId, `${IDS.inst}/recovery/${recoveryId}/c`, "c".repeat(64), "corr-r1"],
        ),
      );

      // Isolate destination: deactivate any other current OTHER docs left by prior cases,
      // then occupy the slot with a controlled collision document.
      await client.query(
        `update public.admission_application_documents
         set is_current = false
         where application_id = $1
           and document_type_id = $2
           and id <> $3
           and is_current = true
           and quarantined_at is null`,
        [IDS.app, IDS.typeOther, docId],
      );
      const conflictDoc = "e1000000-0000-4000-8000-000000000097";
      await client.query(
        `insert into public.admission_application_documents
           (id, institution_id, application_id, document_type_id, storage_bucket, storage_path,
            mime_type, file_size_bytes, document_status, is_current)
         values ($1,$2,$3,$4,'admission-documents',$5,'application/pdf',8,'UPLOADED', true)`,
        [
          conflictDoc,
          IDS.inst,
          IDS.app,
          IDS.typeOther,
          `${IDS.inst}/applications/${IDS.app}/conflict`,
        ],
      );
      await expectError(
        asActor(client, IDS.gsa, () =>
          client.query(
            `select * from public.data_protection_finalize_document_restore($1,$2,$3)`,
            [recoveryId, docId, "corr-r1-conflict"],
          ),
        ),
        "restore destination occupied",
      );

      // Clear collision and restore
      await client.query(
        `update public.admission_application_documents set is_current=false where id=$1`,
        [conflictDoc],
      );
      const restored = await asActor(client, IDS.gsa, () =>
        client.query(
          `select * from public.data_protection_finalize_document_restore($1,$2,$3)`,
          [recoveryId, docId, "corr-r1-ok"],
        ),
      );
      assert(restored.rows[0].operation_status === "RESTORED", "expected RESTORED");
      const again = await asActor(client, IDS.gsa, () =>
        client.query(
          `select * from public.data_protection_finalize_document_restore($1,$2,$3)`,
          [recoveryId, docId, "corr-r1-ok-2"],
        ),
      );
      assert(again.rows[0].operation_status === "RESTORED", "idempotent restore");
      const { rows: docs } = await client.query(
        `select quarantined_at, is_current from public.admission_application_documents where id=$1`,
        [docId],
      );
      assert(docs[0].quarantined_at === null, "quarantine cleared");
      assert(docs[0].is_current === true, "document current again");
    });

    await check("concurrent restore: only one logical success under lock", async () => {
      const key = "idem-key-concurrent";
      const docId = "e1000000-0000-4000-8000-000000000096";
      await client.query(
        `insert into public.admission_application_documents
           (id, institution_id, application_id, document_type_id, storage_bucket, storage_path,
            mime_type, file_size_bytes, document_status)
         values ($1,$2,$3,$4,'admission-documents',$5,'application/pdf',9,'UPLOADED')`,
        [docId, IDS.inst, IDS.app, IDS.typeOther, `${IDS.inst}/applications/${IDS.app}/concurrent`],
      );
      const started = await asActor(client, IDS.uploader, () =>
        begin(docId, "Concurrent restore preparation", key),
      );
      const recoveryId = started.rows[0].id;
      await asActor(client, IDS.uploader, () =>
        client.query(
          `select * from public.data_protection_finalize_document_quarantine(
             $1,$2,$3,9,'application/pdf',null,$4
           )`,
          [recoveryId, `${IDS.inst}/recovery/${recoveryId}/x`, "d".repeat(64), "corr-c1"],
        ),
      );
      // Clear any other current OTHER docs (including prior restore case) so only this
      // quarantined document is eligible to reclaim the type slot.
      await client.query(
        `update public.admission_application_documents
         set is_current = false
         where application_id = $1
           and document_type_id = $2
           and id <> $3
           and is_current = true
           and quarantined_at is null`,
        [IDS.app, IDS.typeOther, docId],
      );

      const c1 = new Client({
        host: "localhost",
        port: PORT,
        user: "postgres",
        password: "postgres",
        database: "postgres",
      });
      const c2 = new Client({
        host: "localhost",
        port: PORT,
        user: "postgres",
        password: "postgres",
        database: "postgres",
      });
      await c1.connect();
      await c2.connect();
      try {
        // Overlapping transactions: lock serialization via FOR UPDATE. Bound wait so a
        // stuck lock cannot hang the harness indefinitely.
        const restoreOnce = async (conn, corr) => {
          await conn.query("begin");
          try {
            await conn.query("set local statement_timeout = '8s'");
            // Owner EXECUTE path with GSA JWT claim (Gate A: authenticated has no EXECUTE).
            await conn.query(`select set_config('request.jwt.claim.sub', $1, true)`, [IDS.gsa]);
            const out = await conn.query(
              `select * from public.data_protection_finalize_document_restore($1,$2,$3)`,
              [recoveryId, docId, corr],
            );
            await conn.query("commit");
            return out;
          } catch (error) {
            try {
              await conn.query("rollback");
            } catch {
              /* ignore */
            }
            throw error;
          }
        };
        const settled = await Promise.allSettled([
          restoreOnce(c1, "corr-c-a"),
          restoreOnce(c2, "corr-c-b"),
        ]);
        const fulfilled = settled.filter((s) => s.status === "fulfilled");
        assert(fulfilled.length >= 1, "at least one restore must succeed");
        const { rows } = await client.query(
          `select operation_status, restored_by from public.data_protection_document_recovery where id=$1`,
          [recoveryId],
        );
        assert(rows[0].operation_status === "RESTORED", "final status RESTORED");
        assert(rows[0].restored_by === IDS.gsa, "restored_by must be GSA");
      } finally {
        await c1.end().catch(() => {});
        await c2.end().catch(() => {});
      }
    });

    await check("mark failed sets NEEDS_RECONCILIATION for initiator", async () => {
      const key = "idem-key-recon";
      const docId = "e1000000-0000-4000-8000-000000000095";
      await client.query(
        `insert into public.admission_application_documents
           (id, institution_id, application_id, document_type_id, storage_bucket, storage_path,
            mime_type, file_size_bytes, document_status)
         values ($1,$2,$3,$4,'admission-documents',$5,'application/pdf',7,'UPLOADED')`,
        [docId, IDS.inst, IDS.app, IDS.typeOther, `${IDS.inst}/applications/${IDS.app}/recon`],
      );
      const started = await asActor(client, IDS.uploader, () =>
        begin(docId, "Reconciliation scenario start", key),
      );
      const recoveryId = started.rows[0].id;
      const marked = await asActor(client, IDS.uploader, () =>
        client.query(
          `select * from public.data_protection_mark_document_recovery_failed(
             $1,'UPLOAD_FAILED','copy may exist',true
           )`,
          [recoveryId],
        ),
      );
      assert(marked.rows[0].operation_status === "NEEDS_RECONCILIATION", "expected NEEDS_RECONCILIATION");
      // Original must remain visible (not soft-hidden) because finalize never ran
      const { rows: docs } = await client.query(
        `select quarantined_at, is_current from public.admission_application_documents where id=$1`,
        [docId],
      );
      assert(docs[0].quarantined_at === null, "no silent hide on failed copy");
      assert(docs[0].is_current === true, "original remains current");
    });

    // --- Critical failure / retry scenarios (Phase 4 remaining QA) ---

    await check("interrupted quarantine: COPYING with no soft-hide", async () => {
      const docId = "e1000000-0000-4000-8000-000000000100";
      await client.query(
        `insert into public.admission_application_documents
           (id, institution_id, application_id, document_type_id, storage_bucket, storage_path,
            mime_type, file_size_bytes, document_status)
         values ($1,$2,$3,$4,'admission-documents',$5,'application/pdf',11,'UPLOADED')`,
        [docId, IDS.inst, IDS.app, IDS.typeOther, `${IDS.inst}/applications/${IDS.app}/interrupt`],
      );
      const started = await asActor(client, IDS.uploader, () =>
        begin(docId, "Interrupted after begin (copy simulated outside DB)", "idem-interrupt-1"),
      );
      assert(started.rows[0].operation_status === "COPYING", "must stay COPYING until finalize");
      const { rows: docs } = await client.query(
        `select quarantined_at, quarantine_recovery_id, is_current
         from public.admission_application_documents where id=$1`,
        [docId],
      );
      assert(docs[0].quarantined_at === null, "interrupt must not soft-hide");
      assert(docs[0].quarantine_recovery_id === null, "interrupt must not attach recovery id");
      assert(docs[0].is_current === true, "document remains current after interrupt");
    });

    await check("finalize rejects invalid checksum (DB update aborted, no soft-hide)", async () => {
      const docId = "e1000000-0000-4000-8000-000000000101";
      await client.query(
        `insert into public.admission_application_documents
           (id, institution_id, application_id, document_type_id, storage_bucket, storage_path,
            mime_type, file_size_bytes, document_status)
         values ($1,$2,$3,$4,'admission-documents',$5,'application/pdf',13,'UPLOADED')`,
        [docId, IDS.inst, IDS.app, IDS.typeOther, `${IDS.inst}/applications/${IDS.app}/bad-checksum`],
      );
      const started = await asActor(client, IDS.uploader, () =>
        begin(docId, "Checksum gate before soft-hide", "idem-bad-checksum"),
      );
      const recoveryId = started.rows[0].id;
      await expectError(
        asActor(client, IDS.uploader, () =>
          client.query(
            `select * from public.data_protection_finalize_document_quarantine(
               $1,$2,$3,13,'application/pdf',null,$4
             )`,
            [recoveryId, `${IDS.inst}/recovery/${recoveryId}/x`, "not-a-valid-sha256", "corr-bad-ck"],
          ),
        ),
        "checksum",
      );
      const { rows: docs } = await client.query(
        `select quarantined_at from public.admission_application_documents where id=$1`,
        [docId],
      );
      assert(docs[0].quarantined_at === null, "invalid checksum must not soft-hide");
      const { rows: rec } = await client.query(
        `select operation_status from public.data_protection_document_recovery where id=$1`,
        [recoveryId],
      );
      assert(rec[0].operation_status === "COPYING", "row remains COPYING after rejected finalize");
    });

    await check("audit failure during finalize rolls back soft-hide", async () => {
      const docId = "e1000000-0000-4000-8000-000000000102";
      await client.query(
        `insert into public.admission_application_documents
           (id, institution_id, application_id, document_type_id, storage_bucket, storage_path,
            mime_type, file_size_bytes, document_status)
         values ($1,$2,$3,$4,'admission-documents',$5,'application/pdf',17,'UPLOADED')`,
        [docId, IDS.inst, IDS.app, IDS.typeOther, `${IDS.inst}/applications/${IDS.app}/audit-fail`],
      );
      const started = await asActor(client, IDS.uploader, () =>
        begin(docId, "Audit failure atomicity", "idem-audit-fail"),
      );
      const recoveryId = started.rows[0].id;
      const checksum = "a".repeat(64);
      await client.query(`
        create or replace function public.data_protection_write_document_audit(
          p_institution_id uuid, p_actor_user_id uuid, p_actor_role text, p_action text,
          p_entity_id uuid, p_after jsonb, p_reason text, p_request_id text
        ) returns void language plpgsql security definer set search_path = public as $$
        begin
          raise exception 'FORCED_DOCUMENT_AUDIT_FAILURE';
        end;
        $$;
      `);
      let failed = false;
      try {
        await asActor(client, IDS.uploader, () =>
          client.query(
            `select * from public.data_protection_finalize_document_quarantine(
               $1,$2,$3,17,'application/pdf',null,$4
             )`,
            [recoveryId, `${IDS.inst}/recovery/${recoveryId}/a`, checksum, "corr-audit-fail"],
          ),
        );
      } catch {
        failed = true;
      }
      assert(failed, "finalize must fail when audit raises");
      const { rows: docs } = await client.query(
        `select quarantined_at from public.admission_application_documents where id=$1`,
        [docId],
      );
      assert(docs[0].quarantined_at === null, "audit failure must roll back soft-hide");
      const { rows: rec } = await client.query(
        `select operation_status from public.data_protection_document_recovery where id=$1`,
        [recoveryId],
      );
      assert(rec[0].operation_status === "COPYING", "recovery status rolled back to COPYING");
      // Restore audit helper from Gate A migration for remaining tests
      const mig = readSql(
        "supabase/migrations/20261016190000_data_protection_document_recovery.sql",
      );
      const auditFrag = mig.match(
        /create or replace function public\.data_protection_write_document_audit\([\s\S]*?revoke all on function public\.data_protection_write_document_audit[\s\S]*?;/,
      )?.[0];
      assert(Boolean(auditFrag), "could not restore audit function from migration");
      await client.query(auditFrag);
    });

    await check("safe retry after interrupt: idempotent begin then finalize", async () => {
      const docId = "e1000000-0000-4000-8000-000000000103";
      await client.query(
        `insert into public.admission_application_documents
           (id, institution_id, application_id, document_type_id, storage_bucket, storage_path,
            mime_type, file_size_bytes, document_status)
         values ($1,$2,$3,$4,'admission-documents',$5,'application/pdf',19,'UPLOADED')`,
        [docId, IDS.inst, IDS.app, IDS.typeOther, `${IDS.inst}/applications/${IDS.app}/retry`],
      );
      const key = "idem-safe-retry";
      const first = await asActor(client, IDS.uploader, () =>
        begin(docId, "Retry after interrupted copy", key),
      );
      const again = await asActor(client, IDS.uploader, () =>
        begin(docId, "Retry after interrupted copy", key),
      );
      assert(again.rows[0].id === first.rows[0].id, "retry begin must reuse recovery row");
      assert(again.rows[0].operation_status === "COPYING", "still COPYING before finalize");
      const recoveryId = first.rows[0].id;
      const checksum = "b".repeat(64);
      const finalized = await asActor(client, IDS.uploader, () =>
        client.query(
          `select * from public.data_protection_finalize_document_quarantine(
             $1,$2,$3,19,'application/pdf',null,$4
           )`,
          [recoveryId, `${IDS.inst}/recovery/${recoveryId}/retry`, checksum, "corr-retry"],
        ),
      );
      assert(finalized.rows[0].operation_status === "QUARANTINED", "retry finalize must quarantine");
      const { rows: docs } = await client.query(
        `select quarantined_at, quarantine_recovery_id from public.admission_application_documents where id=$1`,
        [docId],
      );
      assert(docs[0].quarantined_at !== null, "soft-hide after successful retry finalize");
      assert(docs[0].quarantine_recovery_id === recoveryId, "recovery id attached once");
    });

    // --- Gate B latch design (isolated only; not production activation) ---
    await check("Gate B latch bootstrap: wrappers + least-privilege role", async () => {
      const latchSql = readSql("scripts/data-protection/gate-b-latch-bootstrap.sql");
      await client.query(latchSql);
      const { rows: flags } = await client.query(
        `select document_recovery_mutations_enabled from public.data_protection_runtime_flags where id=1`,
      );
      assert(flags[0].document_recovery_mutations_enabled === false, "latch defaults OFF");
    });

    await check("Gate B: executor with latch OFF cannot mutate", async () => {
      await client.query("begin");
      try {
        await client.query("set local role issm_document_recovery_executor");
        await client.query(`select set_config('request.jwt.claim.sub', $1, true)`, [IDS.uploader]);
        let blocked = false;
        try {
          await client.query(
            `select * from public.data_protection_begin_document_quarantine($1,$2,$3,$4)`,
            [
              "e1000000-0000-4000-8000-000000000001",
              "should be blocked by latch",
              "idem-gateb-off",
              "corr-gateb-off",
            ],
          );
        } catch (error) {
          blocked = String(error?.message ?? error).includes("DATA_PROTECTION_FORBIDDEN");
          assert(blocked, `expected latch FORBIDDEN, got: ${error?.message ?? error}`);
        }
        assert(blocked, "executor must be blocked while latch OFF");
      } finally {
        try {
          await client.query("rollback");
        } catch {
          /* ignore */
        }
      }
    });

    await check("Gate B: authenticated still lacks EXECUTE when latch ON", async () => {
      await client.query(
        `update public.data_protection_runtime_flags
         set document_recovery_mutations_enabled = true, updated_at = now()
         where id = 1`,
      );
      await expectError(
        asUser(client, IDS.uploader, () =>
          begin("e1000000-0000-4000-8000-000000000004", "auth bypass attempt", "idem-gateb-auth"),
        ),
        "permission denied",
      );
    });

    await check("Gate B: executor with latch ON can begin (app flag still separate)", async () => {
      const docId = "e1000000-0000-4000-8000-00000000009a";
      await client.query(
        `insert into public.admission_application_documents
           (id, institution_id, application_id, document_type_id, storage_bucket, storage_path,
            mime_type, file_size_bytes, document_status)
         values ($1,$2,$3,$4,'admission-documents',$5,'application/pdf',23,'UPLOADED')`,
        [docId, IDS.inst, IDS.app, IDS.typeOther, `${IDS.inst}/applications/${IDS.app}/gateb`],
      );
      await client.query("begin");
      let row;
      try {
        await client.query("set local role issm_document_recovery_executor");
        await client.query(`select set_config('request.jwt.claim.sub', $1, true)`, [IDS.uploader]);
        const out = await client.query(
          `select * from public.data_protection_begin_document_quarantine($1,$2,$3,$4)`,
          [docId, "Gate B executor path", "idem-gateb-on", "corr-gateb-on"],
        );
        row = out.rows[0];
        await client.query("commit");
      } catch (error) {
        try {
          await client.query("rollback");
        } catch {
          /* ignore */
        }
        throw error;
      }
      assert(row.operation_status === "COPYING", "executor+latch ON must allow begin");
      // Leave latch OFF after design verification (no production activation)
      await client.query(
        `update public.data_protection_runtime_flags
         set document_recovery_mutations_enabled = false, updated_at = now()
         where id = 1`,
      );
    });
  } finally {
    await client.end().catch(() => {});
    await pg.stop().catch(() => {});
  }

  console.log("\nNOT VERIFIED (requires Supabase Storage):");
  for (const item of notVerified) console.log(`  - ${item}`);

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  if (failed.length > 0) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
