#!/usr/bin/env node
/**
 * Disposable local Postgres proof for institution-scoped vendor-company campus FK.
 * Refuses Production and shared QA.
 *
 * Usage:
 *   HR_LOCAL_DB_URL=postgresql://postgres:postgres@127.0.0.1:54329/issm_hr_fk \
 *     node scripts/hr/verify-vendor-map-institution-campus-fk-local.mjs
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
  "20261111114500_hr_attendance_daily_summary_import.sql",
  "20261111143000_hr_attendance_blocked_mapping_state.sql",
  "20261111160000_hr_vendor_company_map_institution_campus_fk.sql",
].map((name) => path.join(root, "supabase/migrations", name));

function refuseSharedTargets(url) {
  const text = String(url ?? "");
  if (!text) throw new Error("HR_LOCAL_DB_URL is required");
  if (text.includes(PRODUCTION_PROJECT_REF)) {
    throw new Error(`refused: Production ${PRODUCTION_PROJECT_REF}`);
  }
  if (text.includes(ISOLATED_DEV_PROJECT_REF) || text.includes("wfjfqrhrvfxhtehipnwv")) {
    throw new Error(`refused: shared QA ${ISOLATED_DEV_PROJECT_REF}`);
  }
  if (!/127\.0\.0\.1|localhost/i.test(text)) {
    throw new Error("refused: localhost disposable DB only");
  }
}

async function main() {
  const url = process.env.HR_LOCAL_DB_URL ?? "";
  refuseSharedTargets(url);
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    await client.query(`
      do $$ begin create role anon nologin; exception when duplicate_object then null; end $$;
      do $$ begin create role authenticated nologin; exception when duplicate_object then null; end $$;
      create extension if not exists pgcrypto;
      drop table if exists public.hr_attendance_vendor_company_maps cascade;
      drop table if exists public.hr_attendance_daily_summaries cascade;
      drop table if exists public.hr_attendance_source_rows cascade;
      drop table if exists public.hr_attendance_raw_events cascade;
      drop table if exists public.hr_attendance_import_batches cascade;
      drop table if exists public.hr_employees cascade;
      drop table if exists public.campuses cascade;
      drop table if exists public.users cascade;
      drop table if exists public.institutions cascade;
      create table public.institutions (id uuid primary key default gen_random_uuid());
      create table public.users (id uuid primary key default gen_random_uuid());
      create table public.campuses (
        id uuid primary key default gen_random_uuid(),
        institution_id uuid not null references public.institutions(id)
      );
      create table public.hr_employees (
        id uuid primary key default gen_random_uuid(),
        institution_id uuid not null references public.institutions(id)
      );
      create table public.hr_attendance_import_batches (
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
      create table public.hr_attendance_raw_events (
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
        language sql stable as $$ select null::uuid $$;
    `);

    for (const file of MIGRATIONS) {
      await client.query(readFileSync(file, "utf8"));
    }

    const a = (await client.query(`insert into public.institutions default values returning id`))
      .rows[0].id;
    const b = (await client.query(`insert into public.institutions default values returning id`))
      .rows[0].id;
    const campusA = (
      await client.query(
        `insert into public.campuses (institution_id) values ($1) returning id`,
        [a],
      )
    ).rows[0].id;
    const campusB = (
      await client.query(
        `insert into public.campuses (institution_id) values ($1) returning id`,
        [b],
      )
    ).rows[0].id;

    // Same-institution mapping must pass (QA-compatible shape).
    await client.query(
      `insert into public.hr_attendance_vendor_company_maps
         (institution_id, vendor_company_label, campus_id, mapping_status)
       values ($1, 'ISSM C1', $2, 'APPROVED')`,
      [a, campusA],
    );

    let crossInstitutionBlocked = false;
    try {
      await client.query(
        `insert into public.hr_attendance_vendor_company_maps
           (institution_id, vendor_company_label, campus_id, mapping_status)
         values ($1, 'CROSS-INST', $2, 'APPROVED')`,
        [a, campusB],
      );
    } catch (error) {
      crossInstitutionBlocked = String(error.code) === "23503";
    }

    // NULL campus_id remains allowed (Default unmapped / pending).
    await client.query(
      `insert into public.hr_attendance_vendor_company_maps
         (institution_id, vendor_company_label, campus_id, mapping_status)
       values ($1, 'Default', null, 'UNREVIEWED')`,
      [a],
    );

    const rls = await client.query(`
      select c.relname, c.relrowsecurity as rls
      from pg_class c
      join pg_namespace n on n.oid=c.relnamespace
      where n.nspname='public' and c.relname='hr_attendance_vendor_company_maps'
    `);
    const fk = await client.query(`
      select conname, pg_get_constraintdef(oid) as def
      from pg_constraint
      where conrelid='public.hr_attendance_vendor_company_maps'::regclass
        and contype='f'
      order by conname
    `);

    // Simulate RLS still present (policies from earlier migration).
    const policies = await client.query(`
      select policyname, cmd from pg_policies
      where schemaname='public' and tablename='hr_attendance_vendor_company_maps'
    `);

    if (!crossInstitutionBlocked) {
      throw new Error("cross-institution campus mapping was not blocked by FK");
    }

    console.log(
      JSON.stringify(
        {
          ok: true,
          sameInstitutionInsert: true,
          crossInstitutionBlocked,
          nullCampusAllowed: true,
          rlsEnabled: rls.rows[0]?.rls === true,
          foreignKeys: fk.rows,
          policies: policies.rows,
          note: "Disposable local only. Shared QA/Production not touched.",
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
