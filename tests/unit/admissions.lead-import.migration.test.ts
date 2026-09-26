import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const migrationPath =
  "supabase/migrations/20260926110000_admissions_bulk_lead_intake_assignment.sql";
const migration = read(migrationPath);

describe("admissions bulk lead intake + assignment migration", () => {
  it("creates import batch/row tables, assignment settings, programme rules, and event tables", () => {
    expect(migration).toContain("create table public.admission_lead_import_batches");
    expect(migration).toContain("create table public.admission_lead_import_rows");
    expect(migration).toContain("create table public.admission_lead_assignment_settings");
    expect(migration).toContain(
      "create table public.admission_lead_assignment_programme_rules",
    );
    expect(migration).toContain("create table public.admission_lead_round_robin_state");
    expect(migration).toContain("create table public.admission_lead_assignment_events");
  });

  it("does not invent priority, city, or campaign columns", () => {
    expect(migration).not.toMatch(/\bpriority\s+text\b/i);
    expect(migration).not.toMatch(/\bcity\s+text\b/i);
    expect(migration).not.toMatch(/\bcampaign_id\b/i);
    expect(migration).not.toMatch(/\bcampaign\s+text\b/i);
    expect(migration).not.toMatch(/create table public\.[a-z_]*(priority|city|campaign)/i);
  });

  it("forces RLS and revokes anon/public access on every new table", () => {
    const tables = [
      "admission_lead_import_batches",
      "admission_lead_import_rows",
      "admission_lead_assignment_settings",
      "admission_lead_assignment_programme_rules",
      "admission_lead_round_robin_state",
      "admission_lead_assignment_events",
    ];
    for (const table of tables) {
      expect(migration).toContain(`alter table public.${table} enable row level security`);
      expect(migration).toContain(`alter table public.${table} force row level security`);
      expect(migration).toContain(`revoke all on table public.${table} from public, anon`);
    }
    expect(migration).not.toMatch(/using\s*\(\s*true\s*\)/i);
    expect(migration).not.toMatch(/create policy[\s\S]*for delete/i);
  });

  it("exposes the lead-ops manager helper and excludes counsellors from it", () => {
    expect(migration).toContain("is_admissions_lead_ops_manager");
    expect(migration).toContain("ADMISSIONS_ADMIN', 'ADMISSIONS_MANAGER'");
    expect(migration).not.toMatch(/is_admissions_lead_ops_manager[\s\S]{0,400}COUNSELLOR/);
  });

  it("provides the round-robin and claim RPCs used by the assignment engine", () => {
    expect(migration).toContain(
      "create or replace function public.admissions_next_round_robin_assignee",
    );
    expect(migration).toContain(
      "create or replace function public.admissions_claim_unassigned_lead",
    );
    expect(migration).toContain("assigned_to_user_id is null");
    expect(migration).toContain("ADMISSIONS_CONFLICT: lead is already assigned or unavailable");
    expect(migration).toContain("revoke all on function public.admissions_next_round_robin_assignee(uuid[]) from public, anon");
    expect(migration).toContain("revoke all on function public.admissions_claim_unassigned_lead(uuid, uuid) from public, anon");
  });

  it("constrains assignment mode and fallback mode enums", () => {
    expect(migration).toContain("'MANUAL', 'ROUND_ROBIN', 'LOAD_BALANCED', 'PROGRAMME_BASED'");
    expect(migration).toContain("fallback_mode in ('MANUAL', 'LOAD_BALANCED')");
  });

  it("stores sanitized/normalized payloads only, never raw file blobs", () => {
    expect(migration).toContain("sanitized_payload jsonb not null default '{}'::jsonb");
    expect(migration).toContain("normalized_payload jsonb not null default '{}'::jsonb");
    expect(migration).not.toMatch(/raw_file|file_bytes|file_blob/i);
  });
});
