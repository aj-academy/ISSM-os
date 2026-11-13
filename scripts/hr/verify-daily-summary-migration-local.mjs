#!/usr/bin/env node
/**
 * Apply HR daily-summary migration to a disposable LOCAL Postgres only.
 * Refuses Production and shared QA project refs. Stop before shared QA apply.
 *
 * Usage:
 *   HR_LOCAL_DB_URL=postgresql://postgres:postgres@127.0.0.1:54329/issm_hr_local \
 *     node scripts/hr/verify-daily-summary-migration-local.mjs
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import {
  ISOLATED_DEV_PROJECT_REF,
  PRODUCTION_PROJECT_REF,
} from "../lib/isolated-dev-write-target.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "../..");
const MIGRATIONS = [
  path.join(
    root,
    "supabase/migrations/20261111114500_hr_attendance_daily_summary_import.sql",
  ),
  path.join(
    root,
    "supabase/migrations/20261111143000_hr_attendance_blocked_mapping_state.sql",
  ),
];

function refuseSharedTargets(url) {
  const text = String(url ?? "");
  if (!text) {
    throw new Error("HR_LOCAL_DB_URL is required (disposable local Postgres only).");
  }
  if (text.includes(PRODUCTION_PROJECT_REF)) {
    throw new Error(`refused: Production project ${PRODUCTION_PROJECT_REF}`);
  }
  if (text.includes(ISOLATED_DEV_PROJECT_REF) || text.includes("wfjfqrhrvfxhtehipnwv")) {
    throw new Error(
      `refused: shared QA/isolated-dev project ${ISOLATED_DEV_PROJECT_REF}. Use disposable local DB only.`,
    );
  }
  if (!/127\.0\.0\.1|localhost/i.test(text)) {
    throw new Error("refused: only localhost / 127.0.0.1 disposable databases are allowed.");
  }
}

async function main() {
  const url = process.env.HR_LOCAL_DB_URL ?? "";
  refuseSharedTargets(url);
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    // Minimal stubs so FK/RLS helper references do not block local structural apply.
    await client.query(`
      do $$ begin
        create role anon nologin;
      exception when duplicate_object then null;
      end $$;
      do $$ begin
        create role authenticated nologin;
      exception when duplicate_object then null;
      end $$;
      create schema if not exists public;
      create extension if not exists pgcrypto;
      create table if not exists public.institutions (
        id uuid primary key default gen_random_uuid()
      );
      create table if not exists public.campuses (
        id uuid primary key default gen_random_uuid(),
        institution_id uuid references public.institutions(id)
      );
      create table if not exists public.users (
        id uuid primary key default gen_random_uuid()
      );
      create table if not exists public.hr_employees (
        id uuid primary key default gen_random_uuid(),
        institution_id uuid not null references public.institutions(id)
      );
      create table if not exists public.hr_attendance_import_batches (
        id uuid primary key default gen_random_uuid(),
        institution_id uuid not null references public.institutions(id),
        source_system text not null default 'ESSL_CSV',
        original_filename text,
        status text not null default 'PREVIEWED',
        row_count integer not null default 0,
        accepted_count integer not null default 0,
        duplicate_count integer not null default 0,
        unmatched_count integer not null default 0,
        invalid_count integer not null default 0,
        committed_by uuid,
        committed_at timestamptz,
        notes text,
        created_at timestamptz not null default timezone('utc', now()),
        updated_at timestamptz not null default timezone('utc', now())
      );
      create table if not exists public.hr_attendance_raw_events (
        id uuid primary key default gen_random_uuid(),
        institution_id uuid not null references public.institutions(id),
        import_batch_id uuid references public.hr_attendance_import_batches(id),
        source_system text not null,
        device_code text,
        vendor_employee_code text not null,
        hr_employee_id uuid references public.hr_employees(id),
        punched_at_raw text not null,
        punched_at timestamptz not null,
        punch_direction text,
        source_record_id text,
        content_hash text not null,
        validation_state text not null default 'ACCEPTED',
        ingested_at timestamptz not null default timezone('utc', now()),
        unique (institution_id, content_hash)
      );
      create or replace function public.is_super_admin() returns boolean
        language sql stable as $$ select true $$;
      create or replace function public.current_app_user_institution_id() returns uuid
        language sql stable as $$ select id from public.institutions limit 1 $$;
    `);
    for (const file of MIGRATIONS) {
      await client.query(readFileSync(file, "utf8"));
    }

    const { rows } = await client.query(`
      select table_name
      from information_schema.tables
      where table_schema = 'public'
        and table_name in (
          'hr_attendance_daily_summaries',
          'hr_attendance_source_rows',
          'hr_attendance_vendor_company_maps'
        )
      order by table_name
    `);

    // Seed institution + batch and verify append-only + content-hash dedupe.
    const seed = await client.query(`
      insert into public.institutions default values returning id
    `);
    const institutionId = seed.rows[0].id;
    // UUID comes from our insert; interpolate for CREATE FUNCTION (no bind params).
    await client.query(`
      create or replace function public.current_app_user_institution_id() returns uuid
        language sql stable as $f$ select '${institutionId}'::uuid $f$
    `);
    const batch = await client.query(
      `insert into public.hr_attendance_import_batches (institution_id, source_system, import_format, status)
       values ($1, 'SYNTHETIC_TEST', 'DAILY_SUMMARY', 'COMMITTED')
       returning id`,
      [institutionId],
    );
    const batchId = batch.rows[0].id;

    const hash = "local-dedupe-hash-001";
    await client.query(
      `insert into public.hr_attendance_daily_summaries (
         institution_id, import_batch_id, vendor_employee_code, attendance_date,
         vendor_status, content_hash, validation_state, review_flags
       ) values ($1,$2,'SYN-1','2026-09-26','Present',$3,'ACCEPTED','[]'::jsonb)`,
      [institutionId, batchId, hash],
    );

    let duplicateBlocked = false;
    try {
      await client.query(
        `insert into public.hr_attendance_daily_summaries (
           institution_id, import_batch_id, vendor_employee_code, attendance_date,
           vendor_status, content_hash, validation_state, review_flags
         ) values ($1,$2,'SYN-1','2026-09-26','Present',$3,'ACCEPTED','[]'::jsonb)`,
        [institutionId, batchId, hash],
      );
    } catch (error) {
      duplicateBlocked = String(error.code) === "23505";
    }

    let updateBlockedForAuthenticated = false;
    // Simulate authenticated role lacking UPDATE privilege (append-only).
    const priv = await client.query(`
      select has_table_privilege('authenticated', 'public.hr_attendance_daily_summaries', 'update') as can_update,
             has_table_privilege('authenticated', 'public.hr_attendance_daily_summaries', 'insert') as can_insert,
             has_table_privilege('authenticated', 'public.hr_attendance_source_rows', 'update') as source_update,
             has_table_privilege('authenticated', 'public.hr_attendance_source_rows', 'insert') as source_insert
    `);
    updateBlockedForAuthenticated = priv.rows[0].can_update === false && priv.rows[0].can_insert === true;

    const rls = await client.query(`
      select c.relname as table_name, c.relrowsecurity as rls_enabled
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public'
        and c.relname in (
          'hr_attendance_daily_summaries',
          'hr_attendance_source_rows',
          'hr_attendance_vendor_company_maps'
        )
      order by c.relname
    `);

    const policies = await client.query(`
      select schemaname, tablename, policyname, cmd
      from pg_policies
      where schemaname = 'public'
        and tablename in (
          'hr_attendance_daily_summaries',
          'hr_attendance_source_rows',
          'hr_attendance_vendor_company_maps'
        )
      order by tablename, policyname
    `);

    console.log(
      JSON.stringify(
        {
          ok: true,
          target: "local-disposable",
          tables: rows.map((row) => row.table_name),
          rls: rls.rows,
          policies: policies.rows,
          privileges: priv.rows[0],
          appendOnlyAuthenticated:
            updateBlockedForAuthenticated && priv.rows[0].source_update === false,
          contentHashDedupe: duplicateBlocked,
          note: "Migration applied on disposable local DB only. Shared QA not touched.",
        },
        null,
        2,
      ),
    );
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
