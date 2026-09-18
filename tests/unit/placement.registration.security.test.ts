import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const migration = read("supabase/migrations/20260916140000_placement_registrations.sql");
const service = read("src/server/services/placement/registrations.ts");
const actions = read("src/server/actions/placement.ts");
const respondFn = migration.slice(migration.indexOf("create or replace function public.respond_to_placement_drive"));

describe("placement registration security contracts", () => {
  it("denies unauthenticated, inactive, and non-student callers", () => {
    expect(respondFn).toContain("PLACEMENT_REGISTRATION_UNAUTHENTICATED");
    expect(respondFn).toContain("PLACEMENT_REGISTRATION_INACTIVE");
    expect(respondFn).toContain("PLACEMENT_REGISTRATION_NOT_STUDENT");
  });

  it("blocks duplicate responses and stale or ineligible registration", () => {
    expect(respondFn).toContain("PLACEMENT_REGISTRATION_ALREADY_RESPONDED");
    expect(respondFn).toContain("PLACEMENT_REGISTRATION_NOT_ELIGIBLE");
    expect(respondFn).toContain("PLACEMENT_REGISTRATION_ELIGIBILITY_STALE");
    expect(migration).toContain("placement_registrations_drive_student_uidx");
  });

  it("blocks non-open drives and closed registration windows", () => {
    expect(respondFn).toContain("PLACEMENT_REGISTRATION_DRIVE_NOT_OPEN");
    expect(respondFn).toContain("PLACEMENT_REGISTRATION_NOT_OPEN");
    expect(respondFn).toContain("PLACEMENT_REGISTRATION_CLOSED");
    expect(respondFn).toContain("v_now := now()");
  });

  it("does not trust browser student or institution identifiers", () => {
    expect(service).not.toContain("p_student_id");
    expect(service).not.toContain("p_institution_id");
    expect(actions).toContain("respondToPlacementDriveAction");
    const respondStart = actions.indexOf("respondToPlacementDriveAction");
    const respondEnd = actions.indexOf("export async function", respondStart + 1);
    const respondAction = actions.slice(respondStart, respondEnd === -1 ? undefined : respondEnd);
    expect(respondAction).not.toContain("studentId");
    expect(respondAction).not.toContain("institutionId");
    expect(respondAction).toContain("driveId");
    expect(respondAction).toContain("response");
  });

  it("keeps student delete/update off registrations and avoids duplicate student masters", () => {
    expect(migration).not.toMatch(
      /create policy\s+\w+\s+on public\.placement_registrations\s+for (insert|update|delete)/i,
    );
    expect(migration).not.toMatch(/grant (insert|update|delete) on table public\.placement_registrations/i);
    expect(migration).toContain("grant select on table public.placement_registrations to authenticated");
    expect(migration).not.toMatch(/create table public\.placement_students/i);
    expect(migration).toContain("entity_type, entity_id");
    expect(migration).toContain("'STUDENT'");
  });
});
