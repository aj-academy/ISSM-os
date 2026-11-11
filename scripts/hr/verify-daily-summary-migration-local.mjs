#!/usr/bin/env node
/**
 * Apply HR daily-summary migration to a disposable LOCAL Postgres only.
 * Refuses Production and shared QA project refs. Stop before shared QA apply.
 *
 * Usage:
 *   HR_LOCAL_DB_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres \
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
const MIGRATION = path.join(
  root,
  "supabase/migrations/20261111114500_hr_attendance_daily_summary_import.sql",
);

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
  const sql = readFileSync(MIGRATION, "utf8");
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    // Minimal stubs so FK/RLS helper references do not block local structural apply.
    await client.query(`
      create schema if not exists public;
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
      create or replace function public.is_super_admin() returns boolean language sql stable as $$ select true $$;
      create or replace function public.current_app_user_institution_id() returns uuid language sql stable as $$
        select id from public.institutions limit 1
      $$;
    `);
    await client.query(sql);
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
    console.log(
      JSON.stringify(
        {
          ok: true,
          target: "local-disposable",
          tables: rows.map((row) => row.table_name),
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
