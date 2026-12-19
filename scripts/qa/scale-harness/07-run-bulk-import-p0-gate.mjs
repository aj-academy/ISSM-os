#!/usr/bin/env node
/**
 * P0 gate: disposable PG + minimal CRM schema + bulk-import RPC benchmarks.
 *
 * Usage (from repo root):
 *   node scripts/qa/scale-harness/07-run-bulk-import-p0-gate.mjs
 *
 * Environment:
 *   BULK_IMPORT_SKIP_50K=1  — skip the 50k row benchmark
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import {
  initDisposableCluster,
  startDisposableServer,
  stopDisposableServer,
  getDisposableDbUrl,
} from "./01-disposable-db-manager.mjs";
import { runBulkImportBenchmark, assertLocalDatabaseUrl } from "./06-bulk-import-setbased-benchmark.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "../../..");
const MIGRATION_PATHS = [
  path.join(REPO_ROOT, "supabase/migrations/20261201121000_admissions_bulk_lead_import_setbased.sql"),
  path.join(REPO_ROOT, "supabase/migrations/20261201122000_admissions_bulk_lead_import_p0_hardening.sql"),
];

const BENCH_SIZES = [1000, 5000, 10000, 20000, 50000];

const MINIMAL_BULK_IMPORT_SCHEMA = `
create extension if not exists pgcrypto;

create or replace function public.admissions_canonical_mobile(p_value text)
returns text
language sql
immutable
parallel safe
as $$
  select case
    when length(x.d) = 12 and left(x.d, 2) = '91' then right(x.d, 10)
    when length(x.d) = 11 and left(x.d, 1) = '0' then right(x.d, 10)
    else x.d
  end
  from (
    select case when left(r.d, 2) = '00' then substr(r.d, 3) else r.d end as d
    from (select regexp_replace(coalesce(p_value, ''), '\\D', '', 'g') as d) r
  ) x;
$$;

create table if not exists public.institutions (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  short_name text not null,
  timezone text default 'Asia/Kolkata',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.admission_lead_number_counters (
  institution_id uuid not null references public.institutions (id) on delete restrict,
  year_label integer not null,
  last_value integer not null default 0,
  updated_at timestamptz not null default now(),
  primary key (institution_id, year_label)
);

create table if not exists public.admission_leads (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  lead_number text not null,
  first_name text not null,
  middle_name text,
  last_name text not null,
  email text,
  mobile text not null,
  mobile_canonical text generated always as (public.admissions_canonical_mobile(mobile)) stored,
  email_normalized text generated always as (nullif(lower(btrim(email)), '')) stored,
  programme_id uuid,
  admission_program_offering_id uuid,
  source text not null default 'OTHER',
  status text not null default 'NEW',
  assigned_to_user_id uuid,
  enquiry_summary text,
  external_provider text,
  external_lead_id text,
  external_form_or_campaign text,
  intake_received_at timestamptz,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  unique (institution_id, lead_number),
  unique (id, institution_id)
);

create index if not exists admission_leads_open_mobile_canonical_idx
  on public.admission_leads (institution_id, mobile_canonical)
  where deleted_at is null and status not in ('CLOSED', 'NOT_INTERESTED');

create index if not exists admission_leads_open_email_normalized_idx
  on public.admission_leads (institution_id, email_normalized)
  where email_normalized is not null and deleted_at is null
    and status not in ('CLOSED', 'NOT_INTERESTED');

create index if not exists admission_leads_external_import_idx
  on public.admission_leads (institution_id, external_provider, external_lead_id)
  where external_provider is not null and deleted_at is null;

create table if not exists public.admission_lead_import_batches (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  source_filename text not null,
  fixed_source text,
  status text not null default 'PREVIEWED',
  total_rows integer not null default 0,
  valid_rows integer not null default 0,
  duplicate_rows integer not null default 0,
  invalid_rows integer not null default 0,
  accepted_rows integer not null default 0,
  uploaded_by uuid,
  uploaded_at timestamptz not null default now(),
  confirmed_at timestamptz,
  confirmed_by uuid,
  assignment_strategy text not null default 'UNASSIGNED',
  fixed_assignee_user_id uuid,
  column_mapping jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, institution_id)
);

create table if not exists public.admission_lead_import_rows (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  batch_id uuid not null,
  row_number integer not null,
  status text not null,
  validation_reason text,
  created_lead_id uuid,
  assigned_to_user_id uuid,
  normalized_payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  foreign key (batch_id, institution_id)
    references public.admission_lead_import_batches (id, institution_id)
    on delete cascade,
  unique (batch_id, row_number)
);

create index if not exists admission_lead_import_rows_batch_valid_idx
  on public.admission_lead_import_rows (batch_id, institution_id, row_number)
  where status = 'VALID';

create table if not exists public.admission_lead_assignment_events (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  lead_id uuid not null,
  event_type text not null,
  previous_owner_user_id uuid,
  new_owner_user_id uuid,
  assignment_mode text,
  reason text,
  import_batch_id uuid references public.admission_lead_import_batches (id) on delete set null,
  performed_by uuid,
  performed_at timestamptz not null default now(),
  foreign key (lead_id, institution_id)
    references public.admission_leads (id, institution_id)
    on delete cascade
);

create table if not exists public.admission_lead_sources (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  code text not null,
  name text not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, institution_id)
);

create table if not exists public.admission_lead_source_attributions (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  lead_id uuid not null,
  source_id uuid not null,
  origin text not null default 'IMPORT',
  is_primary boolean not null default false,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  import_batch_id uuid,
  form_or_campaign text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (lead_id, institution_id)
    references public.admission_leads (id, institution_id)
    on delete cascade,
  foreign key (source_id, institution_id)
    references public.admission_lead_sources (id, institution_id)
    on delete restrict,
  unique (lead_id, source_id)
);

create table if not exists public.admission_lead_duplicate_submissions (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  status text not null default 'AUTO_MATCHED',
  duplicate_type text not null default 'IMPORT',
  match_reason text,
  incoming_first_name text,
  incoming_last_name text,
  incoming_mobile text,
  incoming_email text,
  source_code text,
  source_id uuid,
  vendor_label text,
  import_batch_id uuid,
  import_row_id uuid,
  existing_lead_id uuid,
  attribution_id uuid,
  received_at timestamptz not null default now(),
  foreign key (existing_lead_id, institution_id)
    references public.admission_leads (id, institution_id)
    on delete set null
);

create table if not exists public.admission_integration_intake_events (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  provider text not null,
  external_lead_id text,
  idempotency_key text not null,
  result text not null,
  lead_id uuid references public.admission_leads (id) on delete set null,
  existing_lead_id uuid references public.admission_leads (id) on delete set null,
  form_or_campaign text,
  source text,
  assignment_mode text,
  assigned_to_user_id uuid,
  received_at timestamptz not null default now(),
  processed_at timestamptz not null default now(),
  unique (institution_id, provider, idempotency_key)
);
`;

async function applySql(client, sql, label) {
  await client.query(sql);
  console.error(`[P0-GATE] Applied ${label}`);
}

async function resetBenchData(client) {
  await client.query(`
    truncate table
      public.admission_integration_intake_events,
      public.admission_lead_duplicate_submissions,
      public.admission_lead_source_attributions,
      public.admission_lead_assignment_events,
      public.admission_lead_import_rows,
      public.admission_lead_import_batches,
      public.admission_leads,
      public.admission_lead_number_counters,
      public.admission_lead_sources,
      public.institutions
    restart identity cascade;
  `);
}

async function bootstrapSchema(client) {
  // Disposable cluster may retain prior harness DDL; rebuild public from scratch.
  await applySql(
    client,
    `
      drop schema if exists public cascade;
      create schema public;
      grant all on schema public to postgres;
      grant all on schema public to public;
      comment on schema public is 'standard public schema';
    `,
    "reset public schema",
  );
  await applySql(client, MINIMAL_BULK_IMPORT_SCHEMA, "minimal bulk-import DDL");

  for (const migrationPath of MIGRATION_PATHS) {
    const sql = fs.readFileSync(migrationPath, "utf8");
    await applySql(client, sql, path.basename(migrationPath));
  }
}

async function main() {
  const sizes = process.env.BULK_IMPORT_SKIP_50K === "1"
    ? BENCH_SIZES.filter((n) => n !== 50_000)
    : BENCH_SIZES;

  initDisposableCluster();
  await startDisposableServer();

  const dbUrl = getDisposableDbUrl();
  assertLocalDatabaseUrl(dbUrl);

  const client = new pg.Client({ connectionString: dbUrl });
  await client.connect();

  const results = [];
  let safety = null;
  try {
    // Disposable bench only: reduce fsync wait without changing production migrations.
    await client.query("set synchronous_commit = off");
    await bootstrapSchema(client);
    await resetBenchData(client);

    let mobileSeed = 0;
    for (const rowCount of sizes) {
      console.error(`[P0-GATE] Benchmark ${rowCount} rows starting...`);
      const report = await runBulkImportBenchmark(client, {
        rows: rowCount,
        chunkSize: 5000,
        commit: true,
        mobileSeed,
      });
      console.error(
        `[P0-GATE] Benchmark ${rowCount} done: ${report.elapsedMs}ms accepted=${report.accepted} chunks=${report.chunks} remaining=${report.remaining}`,
      );
      results.push({ rowCount, ...report });
      mobileSeed += rowCount + 10_000;
      await resetBenchData(client);
    }

    // Concurrent chunk safety + idempotent re-process of already-accepted rows.
    console.error("[P0-GATE] Concurrent/idempotency checks starting...");
    const seed = await runBulkImportBenchmark(client, {
      rows: 2000,
      chunkSize: 1000,
      commit: true,
      mobileSeed: mobileSeed + 1,
    });
    const clientB = new pg.Client({ connectionString: dbUrl });
    await clientB.connect();
    try {
      await clientB.query("set synchronous_commit = off");
      const [a, b] = await Promise.all([
        client.query(
          `select public.admissions_bulk_import_process_valid_chunk($1::uuid, $2::uuid, $3::int) as result`,
          [seed.batchId, seed.institutionId, 1000],
        ),
        clientB.query(
          `select public.admissions_bulk_import_process_valid_chunk($1::uuid, $2::uuid, $3::int) as result`,
          [seed.batchId, seed.institutionId, 1000],
        ),
      ]);
      const { rows: leadCounts } = await client.query(
        `select count(*)::int as leads from public.admission_leads where institution_id = $1`,
        [seed.institutionId],
      );
      const { rows: intakeCounts } = await client.query(
        `select count(*)::int as intake from public.admission_integration_intake_events where institution_id = $1`,
        [seed.institutionId],
      );
      safety = {
        seedAccepted: seed.accepted,
        concurrentResults: [a.rows[0]?.result, b.rows[0]?.result],
        leadsAfterConcurrent: leadCounts[0]?.leads,
        intakeAfterConcurrent: intakeCounts[0]?.intake,
        idempotent:
          Number(leadCounts[0]?.leads) === Number(seed.accepted) &&
          Number(intakeCounts[0]?.intake) === Number(seed.accepted),
      };
      console.error(`[P0-GATE] Safety: ${JSON.stringify(safety)}`);
    } finally {
      await clientB.end();
    }
  } finally {
    await client.end();
    await stopDisposableServer();
  }

  const payload = { gate: "bulk-import-p0", results, safety };
  const outPath = path.join(__dirname, "bulk-import-p0-gate-results.json");
  fs.writeFileSync(outPath, `${JSON.stringify(payload, null, 2)}\n`);
  console.log(JSON.stringify(payload, null, 2));
}

main().catch((error) => {
  console.error(error);
  stopDisposableServer().catch(() => {});
  process.exit(1);
});