import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const migrationPath = "supabase/migrations/20260922140000_placement_offers.sql";

describe("placement offers migration", () => {
  it("is present as the Phase 10 offers migration file", () => {
    expect(existsSync(path.resolve(process.cwd(), migrationPath))).toBe(true);
  });

  it("creates placement_offers table with canonical FKs", () => {
    const migration = read(migrationPath);
    expect(migration).toContain("create table public.placement_offers");
    expect(migration).toContain(
      "references public.placement_final_selection_results (id) on delete restrict",
    );
    expect(migration).toContain("references public.student_profiles (id) on delete restrict");
    expect(migration).toContain("references public.institutions (id) on delete restrict");
  });

  it("enforces unique final_selection_result_id (one offer per result)", () => {
    const migration = read(migrationPath);
    expect(migration).toMatch(
      /create unique index placement_offers_result_uidx\s+on public\.placement_offers \(final_selection_result_id\)/i,
    );
  });

  it("has valid status, employment_type, and decline_reason_code check constraints", () => {
    const migration = read(migrationPath);
    expect(migration).toContain("'DRAFT'");
    expect(migration).toContain("'READY_TO_PUBLISH'");
    expect(migration).toContain("'PUBLISHED'");
    expect(migration).toContain("'ACCEPTED'");
    expect(migration).toContain("'DECLINED'");
    expect(migration).toContain("'WITHDRAWN'");
    expect(migration).toContain("'EXPIRED'");
    expect(migration).toContain("'FULL_TIME'");
    expect(migration).toContain("'INTERNSHIP'");
    expect(migration).toContain("'INTERNSHIP_WITH_PPO'");
    expect(migration).toContain("'APPRENTICESHIP'");
    expect(migration).toContain("'CONTRACT'");
    expect(migration).toContain("'OTHER'");
    expect(migration).toContain("'ACCEPTED_ANOTHER_OFFER'");
    expect(migration).toContain("'COMPENSATION'");
    expect(migration).toContain("'LOCATION'");
    expect(migration).toContain("'ROLE_MISMATCH'");
    expect(migration).toContain("'HIGHER_STUDIES'");
    expect(migration).toContain("'PERSONAL_REASON'");
  });

  it("forces RLS and does not grant broad authenticated write access", () => {
    const migration = read(migrationPath);
    expect(migration).toContain("force row level security");
    expect(migration).not.toMatch(/grant insert on table public\.placement_offers/i);
    expect(migration).not.toMatch(/grant update on table public\.placement_offers/i);
    expect(migration).not.toMatch(/grant delete on table public\.placement_offers/i);
  });

  it("creates security definer RPCs for all offer operations", () => {
    const migration = read(migrationPath);
    expect(migration).toContain("create or replace function public.create_placement_offer");
    expect(migration).toContain("create or replace function public.update_placement_offer_draft");
    expect(migration).toContain("create or replace function public.transition_placement_offer");
    expect(migration).toContain("create or replace function public.correct_placement_offer");
    expect(migration).toContain("create or replace function public.accept_own_placement_offer");
    expect(migration).toContain("create or replace function public.decline_own_placement_offer");
    expect(migration).toContain("create or replace function public.list_placement_offers_for_drive");
    expect(migration).toContain("create or replace function public.list_own_placement_offers");
    expect(migration).toContain(
      "create or replace function public.list_placement_offer_identifiers",
    );
    expect(migration).toMatch(/security definer/);
  });

  it("accept and decline RPCs have no p_student_id parameter in their signature", () => {
    const migration = read(migrationPath);
    // Extract just the function signature (parameters list) for accept
    const acceptStart = migration.indexOf("create or replace function public.accept_own_placement_offer");
    const acceptParenOpen = migration.indexOf("(", acceptStart);
    const acceptParenClose = migration.indexOf(")", acceptParenOpen);
    const acceptSignature = migration.slice(acceptParenOpen, acceptParenClose + 1);
    expect(acceptSignature).not.toContain("p_student_id");

    // Extract just the function signature (parameters list) for decline
    const declineStart = migration.indexOf("create or replace function public.decline_own_placement_offer");
    const declineParenOpen = migration.indexOf("(", declineStart);
    const declineParenClose = migration.indexOf(")", declineParenOpen);
    const declineSignature = migration.slice(declineParenOpen, declineParenClose + 1);
    expect(declineSignature).not.toContain("p_student_id");
    // Decline should have decline_reason_code
    expect(declineSignature).toContain("p_decline_reason_code");
  });

  it("derives student identity from auth.uid() in accept/decline", () => {
    const migration = read(migrationPath);
    const acceptFn = migration.slice(
      migration.indexOf("create or replace function public.accept_own_placement_offer"),
      migration.indexOf("create or replace function public.decline_own_placement_offer"),
    );
    expect(acceptFn).toContain("auth.uid()");
    expect(acceptFn).toContain("student_profiles");
    expect(acceptFn).toContain("sp.user_id = auth.uid()");
  });

  it("does not modify P9 tables, does not create P11 joining table, and does not assign placed_flag", () => {
    const migration = read(migrationPath);
    // Must not ALTER the P9 tables
    expect(migration).not.toMatch(/alter table public\.placement_final_selection/i);
    // Must not assign to placed_flag (SQL column assignment, not a comment)
    expect(migration).not.toMatch(/placed_flag\s*=/i);
    // Must not create P11 joining table
    expect(migration).not.toMatch(/create table public\.placement_joinings/i);
    expect(migration).not.toMatch(/create table public\.joining/i);
  });

  it("defaults currency to INR with a check constraint", () => {
    const migration = read(migrationPath);
    expect(migration).toContain("default 'INR'");
    expect(migration).toMatch(/placement_offers_currency_check/);
    expect(migration).toContain("currency = 'INR'");
  });

  it("implements lazy expiry (PLACEMENT_OFFER_EXPIRED + DEADLINE_PASSED) without a background scheduler", () => {
    const migration = read(migrationPath);
    const followUp = read("supabase/migrations/20260926120000_placement_offers_lazy_expiry.sql");
    expect(migration).toContain("PLACEMENT_OFFER_EXPIRED");
    expect(migration).toContain("PLACEMENT_OFFER_DEADLINE_PASSED");
    expect(migration).toContain("acceptance_deadline");
    expect(migration).toContain("EXPIRED");
    expect(followUp).toContain("expire_placement_offer_if_due");
    expect(followUp).toContain("PLACEMENT_OFFER_EXPIRED");
    // Must be inside accept/decline/expire helpers, not a cron job
    expect(migration).not.toContain("pg_cron");
    expect(followUp).not.toContain("pg_cron");
    expect(migration).not.toContain("schedule(");
  });

  it("revokes public and anon execute on privileged offer functions", () => {
    const migration = read(migrationPath);
    expect(migration).toContain("from public, anon");
    expect(migration).toMatch(/revoke all on function public\.create_placement_offer/i);
    expect(migration).toMatch(/revoke all on function public\.transition_placement_offer/i);
    expect(migration).toMatch(/revoke all on function public\.correct_placement_offer/i);
    expect(migration).toMatch(/grant execute on function public\.create_placement_offer/i);
    expect(migration).toMatch(/grant execute on function public\.accept_own_placement_offer/i);
  });

  it("keeps direct authenticated mutation off the offers table", () => {
    const migration = read(migrationPath);
    expect(migration).not.toMatch(
      /create policy\s+\w+\s+on public\.placement_offers\s+for (insert|update|delete)/i,
    );
    expect(migration).not.toMatch(/grant (insert|update|delete) on table public\.placement_offers/i);
  });
});
