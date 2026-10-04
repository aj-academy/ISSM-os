import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

function extractBody(sql: string, marker: string): string {
  const start = sql.indexOf(marker);
  expect(start).toBeGreaterThanOrEqual(0);
  const asIdx = sql.indexOf("as $$", start);
  const endIdx = sql.indexOf("$$;", asIdx + 5);
  expect(asIdx).toBeGreaterThanOrEqual(0);
  expect(endIdx).toBeGreaterThan(asIdx);
  return sql.slice(asIdx + 5, endIdx).replace(/\r\n/g, "\n").trim();
}

const poolPath = "supabase/migrations/20260930205115_placement_candidate_pool.sql";
const opportunitiesPath =
  "supabase/migrations/20261001060121_placement_student_opportunities.sql";

describe("placement candidate pool recovered migration", () => {
  it("is present with preserved remote version and name", () => {
    expect(existsSync(path.resolve(process.cwd(), poolPath))).toBe(true);
    const migration = read(poolPath);
    expect(poolPath).toContain("20260930205115_placement_candidate_pool");
    expect(migration).toContain(
      "Recovered from deployed DEV catalog after original migration source was lost",
    );
  });

  it("creates list_placement_candidate_pool with catalog contract", () => {
    const migration = read(poolPath);
    expect(migration).toContain(
      "create or replace function public.list_placement_candidate_pool(p_drive_id uuid)",
    );
    expect(migration).toMatch(/returns\s+jsonb/i);
    expect(migration).toMatch(/language\s+plpgsql/i);
    expect(migration).toMatch(/\bstable\b/i);
    expect(migration).toMatch(/security\s+definer/i);
    expect(migration).toMatch(/set\s+search_path\s*=\s*public/i);
  });

  it("authorizes placement operators and scopes by institution", () => {
    const migration = read(poolPath);
    const body = extractBody(
      migration,
      "create or replace function public.list_placement_candidate_pool",
    );
    expect(body).toContain("auth.uid()");
    expect(body).toContain("current_app_user_is_active()");
    expect(body).toContain("is_placement_operator()");
    expect(body).toContain("current_app_user_institution_id()");
    expect(body).toContain("placement_drives");
    expect(body).toContain("d.institution_id = v_inst");
    expect(body).toContain("placement_eligibility_snapshots");
    expect(body).toContain("placement_candidate_inclusions");
    expect(body).not.toMatch(/\bexecute\s+/i);
    expect(body).not.toMatch(/\bformat\s*\(/i);
  });

  it("does not write eligibility or registrations and is function-only", () => {
    const migration = read(poolPath);
    expect(migration).not.toMatch(/^\s*create table\b/im);
    expect(migration).not.toMatch(/^\s*create policy\b/im);
    expect(migration).not.toMatch(/^\s*create index\b/im);
    expect(migration).not.toMatch(/^\s*insert into\b/im);
    expect(migration).not.toMatch(/^\s*update\s+public\./im);
    expect(migration).not.toMatch(/^\s*delete from\b/im);
    expect(migration).toContain("Does not read or write registrations");
  });

  it("revokes public/anon execute and grants authenticated only", () => {
    const migration = read(poolPath);
    expect(migration).toMatch(
      /revoke all on function public\.list_placement_candidate_pool\(uuid\)[\s\S]*from public, anon/i,
    );
    expect(migration).toMatch(
      /grant execute on function public\.list_placement_candidate_pool\(uuid\)[\s\S]*to authenticated/i,
    );
    expect(migration).not.toMatch(/grant execute[\s\S]*to anon/i);
    expect(migration).not.toMatch(/grant execute[\s\S]*to public/i);
  });

  it("preserves the deployed function comment", () => {
    const migration = read(poolPath);
    expect(migration).toContain(
      "Eligible snapshot students union manual inclusions, one row per student",
    );
  });
});

describe("placement student opportunities recovered migration", () => {
  it("is present with preserved remote version and name", () => {
    expect(existsSync(path.resolve(process.cwd(), opportunitiesPath))).toBe(true);
    const migration = read(opportunitiesPath);
    expect(opportunitiesPath).toContain("20261001060121_placement_student_opportunities");
    expect(migration).toContain(
      "Recovered from deployed DEV catalog after original migration source was lost",
    );
  });

  it("creates list_own_placement_opportunities with catalog contract", () => {
    const migration = read(opportunitiesPath);
    expect(migration).toContain(
      "create or replace function public.list_own_placement_opportunities()",
    );
    expect(migration).toMatch(/returns\s+jsonb/i);
    expect(migration).toMatch(/language\s+plpgsql/i);
    expect(migration).toMatch(/\bstable\b/i);
    expect(migration).toMatch(/security\s+definer/i);
    expect(migration).toMatch(/set\s+search_path\s*=\s*public/i);
  });

  it("authorizes active students and scopes by own institution/profile", () => {
    const migration = read(opportunitiesPath);
    const body = extractBody(
      migration,
      "create or replace function public.list_own_placement_opportunities",
    );
    expect(body).toContain("auth.uid()");
    expect(body).toContain("is_student()");
    expect(body).toContain("current_app_user_is_active()");
    expect(body).toContain("current_app_user_institution_id()");
    expect(body).toContain("sp.user_id = auth.uid()");
    expect(body).toContain("sp.status = 'ACTIVE'");
    expect(body).toContain("d.status = 'OPEN'");
    expect(body).toContain("placement_eligibility_snapshots");
    expect(body).toContain("placement_candidate_inclusions");
    expect(body).not.toMatch(/\bexecute\s+/i);
    expect(body).not.toMatch(/\bformat\s*\(/i);
  });

  it("omits contact details fields and does not write state", () => {
    const migration = read(opportunitiesPath);
    const body = extractBody(
      migration,
      "create or replace function public.list_own_placement_opportunities",
    );
    expect(migration).not.toMatch(/^\s*create table\b/im);
    expect(migration).not.toMatch(/^\s*create policy\b/im);
    expect(migration).not.toMatch(/^\s*insert into\b/im);
    expect(migration).not.toMatch(/^\s*update\s+public\./im);
    expect(migration).not.toMatch(/^\s*delete from\b/im);
    expect(body).not.toContain("internal_notes");
    expect(body).not.toContain("contact_");
    expect(body).not.toContain("'contact");
    expect(migration).toContain("Omits contact details and internal notes");
  });

  it("revokes public/anon execute and grants authenticated only", () => {
    const migration = read(opportunitiesPath);
    expect(migration).toMatch(
      /revoke all on function public\.list_own_placement_opportunities\(\)[\s\S]*from public, anon/i,
    );
    expect(migration).toMatch(
      /grant execute on function public\.list_own_placement_opportunities\(\)[\s\S]*to authenticated/i,
    );
    expect(migration).not.toMatch(/grant execute[\s\S]*to anon/i);
  });
});
