import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const migration = read("supabase/migrations/20260916140000_placement_registrations.sql");
const service = read("src/server/services/placement/registrations.ts");

const respondStart = migration.indexOf("create or replace function public.respond_to_placement_drive");
const respondFn = migration.slice(respondStart);

describe("placement registration atomic migration", () => {
  it("defines respond_to_placement_drive with minimal trusted inputs", () => {
    expect(migration).toContain("create or replace function public.respond_to_placement_drive");
    expect(migration).toContain("p_drive_id uuid");
    expect(migration).toContain("p_response text");
    expect(migration).not.toContain("p_student_id");
    expect(migration).not.toContain("p_institution_id");
    expect(migration).not.toContain("p_eligibility_generation_id");
    expect(migration).not.toContain("p_actor_user_id");
  });

  it("requires student role and derives student from auth.uid()", () => {
    expect(respondFn).toContain("public.is_student()");
    expect(respondFn).toContain("where user_id = auth.uid()");
    expect(respondFn).toContain("PLACEMENT_REGISTRATION_NOT_STUDENT");
  });

  it("checks OPEN drive, registration window, current generation, and eligible snapshot", () => {
    expect(respondFn).toContain("v_drive.status <> 'OPEN'");
    expect(respondFn).toContain("registration_opens_at");
    expect(respondFn).toContain("registration_deadline");
    expect(respondFn).toContain("order by rule_version desc");
    expect(respondFn).toContain("and eligible = true");
    expect(respondFn).not.toContain("from public.programmes");
    expect(respondFn).not.toContain("student_academic_enrolments");
  });

  it("inserts registration before required audit in one function", () => {
    expect(respondFn).toContain("insert into public.placement_registrations");
    expect(respondFn).toContain("placement_registration_write_required_audit");
    expect(respondFn.indexOf("insert into public.placement_registrations")).toBeLessThan(
      respondFn.indexOf("perform public.placement_registration_write_required_audit"),
    );
    expect(respondFn).toContain("PLACEMENT_DRIVE_REGISTERED");
    expect(respondFn).toContain("PLACEMENT_DRIVE_NOT_INTERESTED");
    expect(respondFn).toContain("eligibility_generation_id");
  });

  it("wires the service to the RPC without direct table writes", () => {
    const respondService = service.slice(
      service.indexOf("export async function respondToPlacementDrive"),
      service.indexOf("export async function listStudentEligibleOpenDrives"),
    );
    expect(respondService).toContain('rpc("respond_to_placement_drive"');
    expect(respondService).toContain('requireRole(["STUDENT"])');
    expect(respondService).not.toContain("createServiceRoleClient");
    expect(respondService).not.toMatch(/\.insert\(/);
    expect(respondService).not.toMatch(/\.update\(/);
    expect(respondService).not.toMatch(/\.delete\(/);
  });
});
