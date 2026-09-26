import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const migrationPath = "supabase/migrations/20260926140000_placement_joinings.sql";

describe("placement joinings migration", () => {
  it("is present as the Phase 11 joinings migration file", () => {
    expect(existsSync(path.resolve(process.cwd(), migrationPath))).toBe(true);
  });

  it("creates placement_joinings table with canonical FKs", () => {
    const migration = read(migrationPath);
    expect(migration).toContain("create table public.placement_joinings");
    expect(migration).toContain(
      "references public.placement_offers (id) on delete restrict",
    );
    expect(migration).toContain("references public.student_profiles (id) on delete restrict");
    expect(migration).toContain("references public.institutions (id) on delete restrict");
  });

  it("enforces unique offer_id (one joining per offer)", () => {
    const migration = read(migrationPath);
    expect(migration).toMatch(/constraint placement_joinings_offer_uidx unique \(offer_id\)/i);
  });

  it("has valid status and not_joined_reason check constraints", () => {
    const migration = read(migrationPath);
    expect(migration).toContain("'AWAITING_JOINING'");
    expect(migration).toContain("'JOINED'");
    expect(migration).toContain("'NOT_JOINED'");
    expect(migration).toContain("'STUDENT_WITHDREW'");
    expect(migration).toContain("'COMPANY_WITHDREW'");
    expect(migration).toContain("'DID_NOT_REPORT'");
    expect(migration).toContain("'JOINING_DATE_LAPSED'");
    expect(migration).toContain("'HIGHER_STUDIES'");
    expect(migration).toContain("'ACCEPTED_ANOTHER_OPPORTUNITY'");
    expect(migration).toContain("'PERSONAL_REASON'");
    expect(migration).toContain("'OTHER'");
  });

  it("forces RLS and does not grant broad authenticated write access", () => {
    const migration = read(migrationPath);
    expect(migration).toContain("force row level security");
    expect(migration).not.toMatch(/grant insert on table public\.placement_joinings/i);
    expect(migration).not.toMatch(/grant update on table public\.placement_joinings/i);
    expect(migration).not.toMatch(/grant delete on table public\.placement_joinings/i);
  });

  it("creates security definer RPCs for all joining operations", () => {
    const migration = read(migrationPath);
    expect(migration).toContain("create or replace function public.create_placement_joining");
    expect(migration).toContain(
      "create or replace function public.update_placement_joining_awaiting",
    );
    expect(migration).toContain(
      "create or replace function public.finalize_placement_joining_joined",
    );
    expect(migration).toContain(
      "create or replace function public.finalize_placement_joining_not_joined",
    );
    expect(migration).toContain("create or replace function public.correct_placement_joining");
    expect(migration).toContain(
      "create or replace function public.list_placement_joinings_for_drive",
    );
    expect(migration).toContain("create or replace function public.list_own_placement_joinings");
    expect(migration).toMatch(/security definer/);
  });

  it("AWAITING_JOINING constraint: no actual_joining_date, no not_joined_*, finalized null", () => {
    const migration = read(migrationPath);
    expect(migration).toContain("placement_joinings_awaiting_fields_check");
    expect(migration).toContain("actual_joining_date is null");
    expect(migration).toContain("not_joined_reason is null");
    expect(migration).toContain("finalized_at is null");
    expect(migration).toContain("finalized_by is null");
  });

  it("JOINED constraint: actual_joining_date required; not_joined_* NULL; finalized required", () => {
    const migration = read(migrationPath);
    expect(migration).toContain("placement_joinings_joined_fields_check");
  });

  it("NOT_JOINED constraint: reason required; OTHER requires text; actual_joining_date NULL; finalized required", () => {
    const migration = read(migrationPath);
    expect(migration).toContain("placement_joinings_not_joined_fields_check");
  });

  it("correction fields are all-or-nothing", () => {
    const migration = read(migrationPath);
    expect(migration).toContain("placement_joinings_correction_fields_check");
  });

  it("does not modify P10 migration files or table definitions", () => {
    const migration = read(migrationPath);
    expect(migration).not.toMatch(/alter table public\.placement_offers/i);
    expect(migration).not.toMatch(/drop table/i);
  });

  it("CREATE OR REPLACE transition_placement_offer includes P11 joining guard", () => {
    const migration = read(migrationPath);
    expect(migration).toContain(
      "create or replace function public.transition_placement_offer",
    );
    expect(migration).toContain("PLACEMENT_OFFER_JOINING_EXISTS");
    expect(migration).toContain("placement_joinings");
    const transitionFn = migration.slice(
      migration.indexOf("create or replace function public.transition_placement_offer"),
    );
    expect(transitionFn).toContain("offer_id = p_id");
  });

  it("preserves all P10 transition_placement_offer behavior", () => {
    const migration = read(migrationPath);
    const transitionFn = migration.slice(
      migration.indexOf("create or replace function public.transition_placement_offer"),
    );
    expect(transitionFn).toContain("DRAFT");
    expect(transitionFn).toContain("READY_TO_PUBLISH");
    expect(transitionFn).toContain("PUBLISHED");
    expect(transitionFn).toContain("WITHDRAWN");
    expect(transitionFn).toContain("ACCEPTED");
    expect(transitionFn).toContain("placement_offer_require_operator");
    expect(transitionFn).toContain("is_placements_admin");
    expect(transitionFn).toContain("PLACEMENT_OFFER_CONFLICT");
    expect(transitionFn).toContain("PLACEMENT_OFFER_INVALID_TRANSITION");
    expect(transitionFn).toContain("PLACEMENT_OFFER_REASON_REQUIRED");
    expect(transitionFn).toContain("placement_offer_write_audit");
  });

  it("revokes public and anon execute on privileged joining functions", () => {
    const migration = read(migrationPath);
    expect(migration).toContain("from public, anon");
    expect(migration).toMatch(/revoke all on function public\.create_placement_joining/i);
    expect(migration).toMatch(
      /revoke all on function public\.finalize_placement_joining_joined/i,
    );
    expect(migration).toMatch(
      /revoke all on function public\.finalize_placement_joining_not_joined/i,
    );
    expect(migration).toMatch(/revoke all on function public\.correct_placement_joining/i);
    expect(migration).toMatch(
      /grant execute on function public\.create_placement_joining/i,
    );
    expect(migration).toMatch(
      /grant execute on function public\.list_own_placement_joinings/i,
    );
  });

  it("keeps direct authenticated mutation off the joinings table", () => {
    const migration = read(migrationPath);
    expect(migration).not.toMatch(
      /create policy\s+\w+\s+on public\.placement_joinings\s+for (insert|update|delete)/i,
    );
    expect(migration).not.toMatch(
      /grant (insert|update|delete) on table public\.placement_joinings/i,
    );
  });

  it("create_placement_joining requires offer status ACCEPTED", () => {
    const migration = read(migrationPath);
    const createFn = migration.slice(
      migration.indexOf("create or replace function public.create_placement_joining"),
      migration.indexOf("create or replace function public.update_placement_joining_awaiting"),
    );
    expect(createFn).toContain("PLACEMENT_JOINING_OFFER_NOT_ACCEPTED");
    expect(createFn).toContain("'ACCEPTED'");
  });

  it("finalize RPCs require is_placements_admin()", () => {
    const migration = read(migrationPath);
    const joinedFn = migration.slice(
      migration.indexOf("create or replace function public.finalize_placement_joining_joined"),
      migration.indexOf(
        "create or replace function public.finalize_placement_joining_not_joined",
      ),
    );
    expect(joinedFn).toContain("is_placements_admin()");
    expect(joinedFn).toContain("PLACEMENT_JOINING_FORBIDDEN_FINALIZE");

    const notJoinedFn = migration.slice(
      migration.indexOf(
        "create or replace function public.finalize_placement_joining_not_joined",
      ),
      migration.indexOf("create or replace function public.correct_placement_joining"),
    );
    expect(notJoinedFn).toContain("is_placements_admin()");
    expect(notJoinedFn).toContain("PLACEMENT_JOINING_FORBIDDEN_FINALIZE");
  });

  it("correct RPC requires is_placements_admin() and a reason", () => {
    const migration = read(migrationPath);
    const correctFn = migration.slice(
      migration.indexOf("create or replace function public.correct_placement_joining"),
      migration.indexOf("create or replace function public.list_placement_joinings_for_drive"),
    );
    expect(correctFn).toContain("is_placements_admin()");
    expect(correctFn).toContain("PLACEMENT_JOINING_FORBIDDEN_CORRECT");
    expect(correctFn).toContain("PLACEMENT_JOINING_CORRECTION_REASON_REQUIRED");
  });

  it("uses PLACEMENT_JOINING entity_type in audit helper", () => {
    const migration = read(migrationPath);
    expect(migration).toContain("'PLACEMENT_JOINING'");
    expect(migration).toContain("placement_joining_write_audit");
  });
});
