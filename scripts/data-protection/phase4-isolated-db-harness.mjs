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
import EmbeddedPostgres from "embedded-postgres";
import { Client } from "pg";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "../..");
const DATA_DIR = path.join(ROOT, ".tmp-phase4-db", "data", "db");
const PORT = Number(process.env.PHASE4_PG_PORT || 55435);

const IDS = {
  inst: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  gsa: "11111111-1111-4111-8111-111111111111",
  uploader: "33333333-3333-4333-8333-333333333333",
  outsider: "66666666-6666-4666-8666-666666666666",
  typeOther: "c1000000-0000-4000-8000-000000000001",
  typeIdentity: "c1000000-0000-4000-8000-000000000002",
  app: "d1000000-0000-4000-8000-000000000001",
  docOther: "e1000000-0000-4000-8000-000000000001",
  docIdentity: "e1000000-0000-4000-8000-000000000002",
  docVerified: "e1000000-0000-4000-8000-000000000003",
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
    await client.query(readSql("supabase/migrations/20261016190000_data_protection_document_recovery.sql"));

    await client.query(
      `insert into public.institutions (id, name, short_name) values ($1,'Institution A','A')
       on conflict (id) do nothing`,
      [IDS.inst],
    );
    for (const [id, email, name] of [
      [IDS.gsa, "gsa@issm.test", "GSA"],
      [IDS.uploader, "uploader@issm.test", "Uploader"],
      [IDS.outsider, "faculty@issm.test", "Faculty"],
    ]) {
      await client.query(
        `insert into public.users (id, institution_id, email, full_name) values ($1,$2,$3,$4)
         on conflict (id) do nothing`,
        [id, IDS.inst, email, name],
      );
    }
    await client.query(
      `insert into public.user_roles (user_id, role_id, status)
       select $1, r.id, 'ACTIVE' from public.roles r where r.code = 'GLOBAL_SUPER_ADMIN'
       on conflict do nothing`,
      [IDS.gsa],
    );
    await client.query(
      `insert into public.admissions_staff_memberships (user_id, institution_id, role_code, status)
       values ($1,$2,'COUNSELLOR','ACTIVE')`,
      [IDS.uploader, IDS.inst],
    );
    await client.query(
      `insert into public.admission_document_types (id, institution_id, category) values
         ($1,$3,'OTHER'), ($2,$3,'IDENTITY')`,
      [IDS.typeOther, IDS.typeIdentity, IDS.inst],
    );
    const docPath = (n) => `${IDS.inst}/applications/${IDS.app}/${n}`;
    await client.query(
      `insert into public.admission_application_documents
         (id, institution_id, application_id, document_type_id, storage_bucket, storage_path,
          mime_type, file_size_bytes, document_status)
       values
         ($1,$6,$7,$2,'admission-documents',$8,'application/pdf',10,'UPLOADED'),
         ($3,$6,$7,$4,'admission-documents',$9,'application/pdf',10,'UPLOADED'),
         ($5,$6,$7,$2,'admission-documents',$10,'application/pdf',10,'VERIFIED')`,
      [
        IDS.docOther, IDS.typeOther, IDS.docIdentity, IDS.typeIdentity, IDS.docVerified,
        IDS.inst, IDS.app, docPath("other"), docPath("identity"), docPath("verified"),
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
        asUser(client, IDS.uploader, () => begin(IDS.docIdentity)),
        "only OTHER category documents may be quarantined",
      );
    });

    await check("begin rejects non-eligible status", async () => {
      await expectError(
        asUser(client, IDS.uploader, () => begin(IDS.docVerified)),
        "is not eligible",
      );
    });

    await check("begin rejects non-uploader without GSA", async () => {
      await expectError(
        asUser(client, IDS.outsider, () => begin(IDS.docOther)),
        "DATA_PROTECTION_FORBIDDEN",
      );
    });

    await check("begin accepts eligible OTHER document and is idempotent", async () => {
      const key = "idem-key-0001";
      const first = await asUser(client, IDS.uploader, () => begin(IDS.docOther, "Duplicate upload removal", key));
      assert(first.rows[0].operation_status === "COPYING", "expected COPYING");
      const again = await asUser(client, IDS.uploader, () => begin(IDS.docOther, "Duplicate upload removal", key));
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
