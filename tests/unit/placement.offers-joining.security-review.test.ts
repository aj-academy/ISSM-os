import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  canDecideOwnPlacementOffer,
  canFinalizePlacementJoining,
  canRecordPlacementOfferDecision,
} from "@/server/authz/placement";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const migrationPath =
  "supabase/migrations/20261009180000_placement_offers_staff_decision.sql";
const originalOffersMigration = "supabase/migrations/20260922140000_placement_offers.sql";

describe("Offers & Joining pre-PR security review", () => {
  it("authorization matrix: only Placement Admin records decisions / finalizes joining", () => {
    expect(canRecordPlacementOfferDecision(["MODULE_ADMIN"])).toBe(true);
    expect(canRecordPlacementOfferDecision(["GLOBAL_SUPER_ADMIN"])).toBe(true);
    // Legacy SUPER_ADMIN is treated as platform global admin in app authz.
    expect(canRecordPlacementOfferDecision(["SUPER_ADMIN"])).toBe(true);
    expect(canRecordPlacementOfferDecision(["PLACEMENT_COORDINATOR"])).toBe(false);
    expect(canRecordPlacementOfferDecision(["STUDENT"])).toBe(false);
    expect(canRecordPlacementOfferDecision(["FACULTY"])).toBe(false);
    expect(canRecordPlacementOfferDecision([])).toBe(false);

    expect(canDecideOwnPlacementOffer(["STUDENT"])).toBe(false);
    expect(canDecideOwnPlacementOffer(["MODULE_ADMIN"])).toBe(false);

    expect(canFinalizePlacementJoining(["MODULE_ADMIN"])).toBe(true);
    expect(canFinalizePlacementJoining(["PLACEMENT_COORDINATOR"])).toBe(false);
    expect(canFinalizePlacementJoining(["STUDENT"])).toBe(false);
  });

  it("staff decision RPC is admin-gated, institution-scoped, and rejects non-PUBLISHED", () => {
    expect(existsSync(path.resolve(process.cwd(), migrationPath))).toBe(true);
    const migration = read(migrationPath);
    const fn = migration.slice(
      migration.indexOf("create or replace function public.record_placement_offer_decision"),
      migration.indexOf("create or replace function public.list_placement_offers_joining_board"),
    );
    expect(fn).toContain("set search_path = public");
    expect(fn).toContain("security definer");
    expect(fn).toContain("placement_offer_require_operator()");
    expect(fn).toContain("is_placements_admin()");
    expect(fn).toContain("PLACEMENT_OFFER_FORBIDDEN_DECISION");
    expect(fn).toContain("o.institution_id = v_inst");
    expect(fn).toContain("updated_by = auth.uid()");
    expect(fn).toContain("v_before.status <> 'PUBLISHED'");
    expect(fn).toContain("PLACEMENT_OFFER_NOT_PUBLISHED");
    expect(fn).toContain("PLACEMENT_OFFER_CONFIRMATION_SOURCE_REQUIRED");
    expect(fn).toContain("PLACEMENT_OFFER_DECLINE_CODE_REQUIRED");
    expect(fn).not.toContain("p_actor");
    expect(fn).not.toContain("p_institution_id");
    expect(fn).not.toContain("execute format");
    expect(fn).not.toContain("EXECUTE format");
  });

  it("retired student RPCs always deny authenticated callers after auth check", () => {
    const migration = read(migrationPath);
    const accept = migration.slice(
      migration.indexOf("create or replace function public.accept_own_placement_offer"),
      migration.indexOf("create or replace function public.decline_own_placement_offer"),
    );
    const decline = migration.slice(
      migration.indexOf("create or replace function public.decline_own_placement_offer"),
      migration.indexOf("create or replace function public.record_placement_offer_decision"),
    );
    expect(accept).toContain("auth.uid() is null");
    expect(accept).toContain("PLACEMENT_OFFER_UNAUTHENTICATED");
    expect(accept).toContain("PLACEMENT_OFFER_STUDENT_DECISION_DISABLED");
    expect(decline).toContain("PLACEMENT_OFFER_STUDENT_DECISION_DISABLED");
    expect(accept).toContain("set search_path = public");
    expect(decline).toContain("set search_path = public");
  });

  it("transition RPC cannot bypass into ACCEPTED/DECLINED", () => {
    const migration = read(originalOffersMigration);
    const transition = migration.slice(
      migration.indexOf("create or replace function public.transition_placement_offer"),
      migration.indexOf("create or replace function public.accept_own_placement_offer"),
    );
    expect(transition).toContain("p_next_status = 'PUBLISHED'");
    expect(transition).toContain("p_next_status = 'WITHDRAWN'");
    expect(transition).not.toMatch(/p_next_status\s*=\s*'ACCEPTED'/);
    expect(transition).not.toMatch(/p_next_status\s*=\s*'DECLINED'/);
  });

  it("board list is SELECTED-only, institution-scoped, and separates draft prep", () => {
    const migration = read(migrationPath);
    const board = migration.slice(
      migration.indexOf("create or replace function public.list_placement_offers_joining_board"),
    );
    expect(board).toContain("placement_offer_require_operator()");
    expect(board).toContain("r.institution_id = v_inst");
    expect(board).toContain("r.status = 'SELECTED'");
    expect(board).toContain("h.status in ('PUBLISHED','CLOSED')");
    expect(board).toContain("p_include_draft_cleared");
    expect(board).toContain("is_actionable");
    expect(board).toContain("set search_path = public");
    expect(board).toContain("revoke all on function public.list_placement_offers_joining_board");
    expect(board).toContain("grant execute on function public.list_placement_offers_joining_board");
  });

  it("migration is additive and unique by version timestamp", () => {
    const migration = read(migrationPath);
    expect(migration).toContain("add column if not exists decision_confirmation_source");
    expect(migration).not.toMatch(/drop table/i);
    expect(migration).not.toMatch(/truncate /i);
    expect(migration).not.toMatch(/delete from public\.placement_offers/i);
    expect(migration).not.toMatch(/delete from public\.placement_joinings/i);
    const siblings = readdirSync(path.resolve(process.cwd(), "supabase/migrations")).filter(
      (name) => name.startsWith("20261009180000_"),
    );
    expect(siblings).toEqual(["20261009180000_placement_offers_staff_decision.sql"]);
  });

  it("service + UI close student decision paths; staff decision uses dedicated action", () => {
    const service = read("src/server/services/placement/offers.ts");
    const actions = read("src/server/actions/placement.ts");
    const studentUi = read("src/components/placement/student-my-offers-workspace.tsx");
    const boardUi = read("src/components/placement/offers-joining-workspace.tsx");

    expect(service).not.toContain('rpc("accept_own_placement_offer"');
    expect(service).not.toContain('rpc("decline_own_placement_offer"');
    expect(service).toContain('rpc("record_placement_offer_decision"');
    expect(service).toContain("assertCanRecordPlacementOfferDecision");
    expect(actions).toContain("recordPlacementOfferDecisionAction");
    expect(studentUi).not.toContain("Accept Offer");
    expect(studentUi).not.toContain("Decline Offer");
    expect(boardUi).toContain("canRecordDecision");
    expect(boardUi).toContain("Record decision");
  });
});
