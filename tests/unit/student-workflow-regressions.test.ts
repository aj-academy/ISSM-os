import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { keepStudentAttendanceHistoryRow } from "@/lib/attendance/student-history";
import {
  classifyPlacementOpportunityFailure,
  isMissingPlacementRpc,
  placementIdentityNotice,
  placementOpportunityFailureMessage,
} from "@/lib/placement/opportunity-read";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

function sqlFunction(sql: string, name: string) {
  const start = sql.indexOf(`function public.${name}`);
  const next = sql.indexOf("create or replace function public.", start + 1);
  return sql.slice(start, next === -1 ? undefined : next);
}

const migration = read("supabase/migrations/20261027120000_placement_opportunity_list_read_only.sql");
const listMigration = read("supabase/migrations/20261006150000_placement_journey_identity.sql");
const currentIdentity = sqlFunction(migration, "placement_current_student_identity_id()");
const identityState = sqlFunction(migration, "placement_own_journey_identity_state()");
const ensureIdentity = sqlFunction(migration, "ensure_own_placement_journey_identity()");
const opportunityList = sqlFunction(listMigration, "list_own_placement_opportunities()");

describe("placement opportunity read chain", () => {
  it("uses a unique migration version", () => {
    const versions = readdirSync(path.resolve(process.cwd(), "supabase/migrations"))
      .filter((name) => name.endsWith(".sql"))
      .map((name) => name.slice(0, 14));
    expect(versions.filter((version) => version === "20261027120000")).toHaveLength(1);
  });

  it("keeps an existing journey identity and does not insert on the read", () => {
    expect(currentIdentity).toContain("lookup_placement_journey_identity");
    expect(currentIdentity).toContain("if v_id is not null then");
    expect(currentIdentity).toContain("return v_id;");
    expect(currentIdentity).toMatch(/\bstable\b/i);
    expect(currentIdentity.toLowerCase()).not.toContain("insert into");
    expect(currentIdentity).not.toContain("resolve_placement_journey_identity");
    expect(migration).not.toMatch(/grant execute on function public\.lookup_placement_journey_identity/i);
    expect(migration).not.toMatch(/grant execute on function public\.resolve_placement_journey_identity/i);
  });

  it("reports a missing journey identity without hiding later open drives", () => {
    expect(identityState).toContain("return 'UNINITIALIZED';");
    expect(identityState).toContain("return 'READY';");
    expect(identityState).toContain("return 'FORBIDDEN';");
    expect(identityState.toLowerCase()).not.toContain("insert into");
    expect(currentIdentity).toContain("return v_profile;");
    expect(opportunityList).toContain("d.status = 'OPEN'");
    expect(opportunityList).toContain("d.application_audience = 'OPEN'");
    expect(opportunityList).not.toContain("d.status = 'DRAFT'");
    expect(migration).not.toContain("create or replace function public.list_own_placement_opportunities");
  });

  it("creates a missing identity only from the volatile student function", () => {
    expect(ensureIdentity).toMatch(/\bvolatile\b/i);
    expect(ensureIdentity).toContain("resolve_placement_journey_identity");
    expect(ensureIdentity).toContain("public.is_student()");
    expect(ensureIdentity).toContain("sp.user_id = auth.uid()");
    expect(ensureIdentity).toContain("sp.institution_id = v_inst");
    expect(ensureIdentity).toContain("raise exception 'PLACEMENT_IDENTITY_FORBIDDEN'");
    expect(migration).toMatch(
      /revoke all on function public\.ensure_own_placement_journey_identity\(\) from public, anon/i,
    );
    expect(migration).toMatch(
      /grant execute on function public\.ensure_own_placement_journey_identity\(\) to authenticated/i,
    );
    expect(migration).not.toMatch(/grant execute[\s\S]*to anon/i);
  });
});

describe("placement opportunity failure messages", () => {
  const service = read("src/server/services/placement/registrations.ts");
  const list = service.slice(
    service.indexOf("export async function listStudentEligibleOpenDrives"),
    service.indexOf("export async function listPlacementRegistrations"),
  );

  it("does not turn SQLSTATE 25006 into an empty opportunity list", () => {
    expect(classifyPlacementOpportunityFailure("25006")).toBe("unavailable");
    expect(placementOpportunityFailureMessage("unavailable")).toBe(
      "Opportunities could not be loaded. Please try again.",
    );
    expect(placementOpportunityFailureMessage("unavailable")).not.toContain("25006");
    expect(list).toContain("classifyPlacementOpportunityFailure(error.code)");
    expect(list).not.toContain('return [] as StudentEligibleDriveRow[]');
    expect(list).toContain('rpc("list_own_placement_opportunities")');
  });

  it("separates authorization failure from a missing identity", () => {
    expect(classifyPlacementOpportunityFailure("42501")).toBe("forbidden");
    expect(classifyPlacementOpportunityFailure("PGRST301")).toBe("forbidden");
    expect(placementOpportunityFailureMessage("forbidden")).toBe(
      "You do not have access to placement opportunities.",
    );
    expect(placementIdentityNotice("UNINITIALIZED")).toContain("not set up yet");
    expect(placementIdentityNotice("READY")).toBeNull();
    expect(placementIdentityNotice(null)).toBeNull();
    expect(isMissingPlacementRpc("PGRST202")).toBe(true);
    expect(list).toContain('requireRole(["STUDENT"])');
    expect(service).toContain('rpc("ensure_own_placement_journey_identity")');
  });
});

describe("student attendance read bounds", () => {
  const page = read("src/app/(protected)/student/attendance/page.tsx");
  const calculation = read("src/server/services/attendance/calculation.ts");
  const history = calculation.slice(
    calculation.indexOf("export async function listStudentAttendanceHistory"),
    calculation.indexOf("export async function listStudentDailyPresence"),
  );
  const daily = calculation.slice(calculation.indexOf("export async function listStudentDailyPresence"));

  it("renders an empty state and authorizes the student on the server", () => {
    expect(page).toContain('guardRoleRoute(["STUDENT"])');
    expect(page).toContain("No conducted period attendance yet.");
    expect(page).toContain("No daily presence records yet.");
    expect(page).toContain("No attendance history yet.");
    expect(page).toContain('from "@/server/services/attendance/calculation"');
    expect(page).not.toContain('from "@/server/services/attendance"');
  });

  it("keeps history and daily presence limited to the signed-in student", () => {
    expect(history).toContain('.eq("academic_attendance_entries.student_profile_id", input.studentProfileId)');
    expect(history).toContain(".limit(input.limit ?? 100)");
    expect(history).toContain("keepStudentAttendanceHistoryRow");
    expect(daily).toContain('.eq("student_profile_id", input.studentProfileId)');
    expect(daily).toContain('.eq("academic_attendance_sessions.mode", "TWICE_DAILY")');
    expect(daily).toContain('.eq("academic_attendance_sessions.conduct_status", "CONDUCTED")');
    expect(daily).toContain(".limit((input.limitDays ?? 14) * 2)");
  });

  it("shows the viewer's historical rows and drops another student's conducted mark", () => {
    expect(keepStudentAttendanceHistoryRow("NOT_CONDUCTED", false)).toBe(true);
    expect(keepStudentAttendanceHistoryRow("CONDUCTED", true)).toBe(true);
    expect(keepStudentAttendanceHistoryRow("CONDUCTED", false)).toBe(false);
  });
});
