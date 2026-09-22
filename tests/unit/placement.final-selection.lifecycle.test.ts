import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  finalSelectionResultCorrectSchema,
  finalSelectionResultUpsertSchema,
  finalSelectionTransitionSchema,
} from "@/lib/validation/placement";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const migration = read("supabase/migrations/20260922120000_placement_final_selection.sql");

function fn(name: string) {
  const start = migration.indexOf(`create or replace function public.${name}`);
  expect(start).toBeGreaterThan(-1);
  const next = migration.indexOf("create or replace function public.", start + 10);
  return migration.slice(start, next === -1 ? undefined : next);
}

describe("placement final selection lifecycle and validation", () => {
  it("allows only the frozen header transitions", () => {
    const transition = fn("transition_placement_final_selection");
    expect(transition).toContain("p_expected_status = 'DRAFT' and p_next_status = 'RESULTS_DRAFT'");
    expect(transition).toContain(
      "p_expected_status = 'RESULTS_DRAFT' and p_next_status = 'PUBLISHED'",
    );
    expect(transition).toContain("p_expected_status = 'PUBLISHED' and p_next_status = 'CLOSED'");
    expect(transition).toContain("PLACEMENT_FINAL_SELECTION_INVALID_TRANSITION");
  });

  it("validates upsert and correction payloads", () => {
    expect(
      finalSelectionResultUpsertSchema.safeParse({
        finalSelectionId: "11111111-1111-4111-8111-111111111111",
        studentId: "22222222-2222-4222-8222-222222222222",
        status: "SELECTED",
      }).success,
    ).toBe(true);
    expect(
      finalSelectionResultUpsertSchema.safeParse({
        finalSelectionId: "11111111-1111-4111-8111-111111111111",
        studentId: "22222222-2222-4222-8222-222222222222",
        status: "PENDING",
      }).success,
    ).toBe(false);
    expect(
      finalSelectionResultCorrectSchema.safeParse({
        resultId: "11111111-1111-4111-8111-111111111111",
        status: "NOT_SELECTED",
        reason: "",
      }).success,
    ).toBe(false);
    expect(
      finalSelectionResultCorrectSchema.safeParse({
        resultId: "11111111-1111-4111-8111-111111111111",
        status: "SELECTED",
        reason: "Company confirmed hire",
      }).success,
    ).toBe(true);
    expect(
      finalSelectionTransitionSchema.safeParse({
        id: "11111111-1111-4111-8111-111111111111",
        expectedStatus: "RESULTS_DRAFT",
        nextStatus: "PUBLISHED",
      }).success,
    ).toBe(true);
  });

  it("uses COALESCE role/location fallback in student-safe projection", () => {
    const own = fn("list_own_placement_final_selection");
    expect(own).toContain("coalesce(r.selected_role, d.job_role) as role");
    expect(own).toContain("coalesce(r.selected_location, d.job_location) as location");
    expect(own).toContain("c.company_name as company_name");
  });

  it("stores selected_role and selected_location as nullable overrides only", () => {
    expect(migration).toContain("selected_role text,");
    expect(migration).toContain("selected_location text,");
    expect(migration).not.toMatch(/selected_role text not null/);
    expect(migration).not.toMatch(/selected_location text not null/);
  });
});
