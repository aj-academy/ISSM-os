import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  compareStudentAttendanceHistoryRows,
  foldStudentDailyPresence,
  keepStudentAttendanceHistoryRow,
  studentHistoryStatus,
} from "@/lib/attendance/student-history";
import {
  classifyPlacementIdentityEnsureFailure,
  classifyPlacementOpportunityFailure,
  isMissingPlacementRpc,
  isPlacementOpportunityVisible,
  placementIdentityEnsureFailureMessage,
  placementIdentityNotice,
  placementListingStudentId,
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

const migration = read("supabase/migrations/20261030170000_placement_opportunity_list_read_only.sql");
const listMigration = read("supabase/migrations/20261006150000_placement_journey_identity.sql");
const currentIdentity = sqlFunction(migration, "placement_current_student_identity_id()");
const identityState = sqlFunction(migration, "placement_own_journey_identity_state()");
const ensureIdentity = sqlFunction(migration, "ensure_own_placement_journey_identity()");
const opportunityList = sqlFunction(listMigration, "list_own_placement_opportunities()");

describe("placement opportunity read chain", () => {
  it("uses a unique migration version", () => {
    const files = readdirSync(path.resolve(process.cwd(), "supabase/migrations")).filter((name) =>
      name.endsWith(".sql"),
    );
    const versions = files.map((name) => name.slice(0, 14));
    expect(versions.filter((version) => version === "20261030170000")).toHaveLength(1);
    expect(files).toContain("20261030170000_placement_opportunity_list_read_only.sql");
    // Placement must not reuse Assessment Center monitoring (#286) filenames.
    expect(files.some((name) => name.startsWith("20261030120000_placement"))).toBe(false);
    expect(files.some((name) => name.startsWith("20261030150000_placement"))).toBe(false);
    expect(files.some((name) => name.startsWith("20261030160000_placement"))).toBe(false);
    expect(
      files.filter((name) => name.includes("placement_opportunity_list_read_only")),
    ).toEqual(["20261030170000_placement_opportunity_list_read_only.sql"]);
    const duplicates = [...new Set(versions.filter((version, index) => versions.indexOf(version) !== index))];
    expect(duplicates).toEqual([]);
    const faculty = files.filter((name) => name.startsWith("20261027120000_"));
    if (faculty.length > 0) {
      expect(faculty).toEqual(["20261027120000_faculty_interview_participation.sql"]);
    }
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
    expect(service).toContain("classifyPlacementIdentityEnsureFailure");
    expect(service).toContain("placementIdentityEnsureFailureMessage");
  });
});

describe("placement opportunity visibility contract", () => {
  const profileId = "11111111-1111-4111-8111-111111111111";
  const identityId = "22222222-2222-4222-8222-222222222222";
  const otherId = "33333333-3333-4333-8333-333333333333";

  const openWindow = {
    driveStatus: "OPEN",
    sameInstitution: true,
    registrationWindowOpen: true,
  };

  it("keeps an existing journey identity instead of the profile id", () => {
    expect(placementListingStudentId(identityId, profileId)).toBe(identityId);
    expect(placementListingStudentId(null, profileId)).toBe(profileId);
    expect(placementListingStudentId(null, null)).toBeNull();
  });

  it("shows an eligible OPEN drive when the journey identity is missing", () => {
    const listingStudentId = placementListingStudentId(null, profileId);
    expect(
      isPlacementOpportunityVisible({
        ...openWindow,
        applicationAudience: "OPEN",
        listingStudentId,
        snapshotEligibleForListingStudent: false,
        includedForListingStudent: false,
      }),
    ).toBe(true);
  });

  it("hides DRAFT, closed, out-of-window, and other-institution drives", () => {
    const base = {
      ...openWindow,
      applicationAudience: "OPEN",
      listingStudentId: profileId,
      snapshotEligibleForListingStudent: true,
      includedForListingStudent: true,
    };
    expect(isPlacementOpportunityVisible({ ...base, driveStatus: "DRAFT" })).toBe(false);
    expect(isPlacementOpportunityVisible({ ...base, driveStatus: "CLOSED" })).toBe(false);
    expect(isPlacementOpportunityVisible({ ...base, driveStatus: "IN_PROGRESS" })).toBe(false);
    expect(isPlacementOpportunityVisible({ ...base, registrationWindowOpen: false })).toBe(false);
    expect(isPlacementOpportunityVisible({ ...base, sameInstitution: false })).toBe(false);
    expect(isPlacementOpportunityVisible({ ...base, listingStudentId: null })).toBe(false);
  });

  it("does not treat another student's snapshot as eligibility", () => {
    expect(
      isPlacementOpportunityVisible({
        ...openWindow,
        applicationAudience: "RESTRICTED",
        listingStudentId: identityId,
        snapshotEligibleForListingStudent: false,
        includedForListingStudent: false,
      }),
    ).toBe(false);
    expect(
      isPlacementOpportunityVisible({
        ...openWindow,
        applicationAudience: "RESTRICTED",
        listingStudentId: identityId,
        snapshotEligibleForListingStudent: true,
        includedForListingStudent: false,
      }),
    ).toBe(true);
    expect(otherId).not.toBe(identityId);
  });

  it("matches the deployed list predicates and the identity insert key", () => {
    const resolve = sqlFunction(listMigration, "resolve_placement_journey_identity(");
    expect(opportunityList).toContain("v_student := public.placement_current_student_identity_id()");
    expect(opportunityList).toContain("d.institution_id = v_inst");
    expect(opportunityList).toContain("s.student_id = v_student");
    expect(opportunityList).toContain("i.student_id = v_student");
    expect(opportunityList).not.toContain("p_student_id");
    expect(opportunityList.toLowerCase()).not.toContain("insert into");
    expect(resolve).toContain("on conflict (id) do nothing");
    expect(resolve).toContain("values (p_ref, p_institution_id, p_ref)");
    expect(read("supabase/migrations/20260916140000_placement_registrations.sql")).toContain(
      "placement_registrations_drive_student_uidx",
    );
    expect(listMigration).toContain(
      "references public.placement_student_identities (id, institution_id)",
    );
  });
});

describe("placement identity initialization safety", () => {
  it("continues only when the ensure function is absent or the identity row already exists", () => {
    expect(classifyPlacementIdentityEnsureFailure({ code: "PGRST202" })).toBe("continue");
    expect(classifyPlacementIdentityEnsureFailure({ code: "42883" })).toBe("continue");
    expect(classifyPlacementIdentityEnsureFailure({ code: "23505" })).toBe("continue");
    expect(
      classifyPlacementIdentityEnsureFailure({
        code: "P0001",
        message: "PLACEMENT_IDENTITY_FORBIDDEN",
      }),
    ).toBe("forbidden");
    expect(
      classifyPlacementIdentityEnsureFailure({
        code: "P0001",
        message: "PLACEMENT_IDENTITY_CROSS_INSTITUTION",
      }),
    ).toBe("forbidden");
    expect(classifyPlacementIdentityEnsureFailure({ code: "25006", message: "read_only_sql_transaction" })).toBe(
      "unavailable",
    );
  });

  it("does not return internal SQL text", () => {
    expect(placementIdentityEnsureFailureMessage("forbidden")).toBe(
      "You do not have access to placement opportunities.",
    );
    const unavailable = placementIdentityEnsureFailureMessage("unavailable");
    expect(unavailable).toBe("Your placement profile could not be prepared. Please try again.");
    expect(unavailable).not.toContain("PLACEMENT_");
    expect(unavailable).not.toContain("25006");
    expect(read("src/server/services/placement/registrations.ts")).toContain('error?.code === "23505"');
  });

  it("keeps the migration security-definer and free of destructive changes", () => {
    expect(migration.toLowerCase()).toContain("security definer");
    expect(migration).toContain("set search_path = public");
    expect(migration).toContain("notify pgrst, 'reload schema'");
    expect(migration.toLowerCase()).not.toContain("drop table");
    expect(migration.toLowerCase()).not.toContain("delete from");
    expect(migration.toLowerCase()).not.toContain("disable row level security");
    expect(migration).not.toContain("20261026120000_academic_attendance_class_teacher_twice_daily");
    expect(identityState).toMatch(/\bstable\b/i);
    expect(ensureIdentity).toMatch(/\bvolatile\b/i);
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
    const desk = read("src/components/attendance/student-attendance-desk.tsx");
    expect(page).toContain('guardRoleRoute(["STUDENT"])');
    expect(page).toContain("StudentAttendanceDesk");
    expect(desk).toContain("No conducted period attendance yet.");
    expect(desk).toContain("No daily presence records yet.");
    expect(desk).toContain("No attendance history yet.");
    expect(page).toContain('from "@/server/services/attendance/calculation"');
    expect(page).not.toMatch(/from "@\/server\/services\/attendance";/);
    expect(page).toContain('from "@/server/services/student-management/own-student-profile"');
    expect(page).not.toContain('from "@/server/services/student-management/students"');
    expect(page).not.toContain("user-provisioning");
  });

  it("keeps history and daily presence limited to the signed-in student", () => {
    expect(history).toContain('.from("academic_attendance_entries")');
    expect(history).toContain('.eq("student_profile_id", input.studentProfileId)');
    expect(history).toContain("const limit = input.limit ?? 100");
    expect(history).toContain(".limit(limit)");
    expect(history).toContain("keepStudentAttendanceHistoryRow");
    expect(history).toContain("studentHistoryStatus");
    expect(history).toContain("compareStudentAttendanceHistoryRows");
    expect(daily).toContain('.eq("student_profile_id", input.studentProfileId)');
    expect(daily).toContain('.eq("academic_attendance_sessions.mode", "TWICE_DAILY")');
    expect(daily).toContain('.eq("academic_attendance_sessions.conduct_status", "CONDUCTED")');
    expect(daily).toContain(".limit((input.limitDays ?? 14) * 2)");
    expect(daily).toContain("foldStudentDailyPresence");
    expect(page).not.toContain("mark_academic_attendance");
    expect(page).not.toContain("faculty");
  });

  it("shows the viewer's historical rows and drops another student's conducted mark", () => {
    expect(keepStudentAttendanceHistoryRow("NO_CLASS", false)).toBe(true);
    expect(keepStudentAttendanceHistoryRow("CANCELLED", false)).toBe(true);
    expect(keepStudentAttendanceHistoryRow("CONDUCTED", true)).toBe(true);
    expect(keepStudentAttendanceHistoryRow("CONDUCTED", false)).toBe(false);
    expect(studentHistoryStatus("NO_CLASS", "ABSENT")).toBeNull();
    expect(studentHistoryStatus("FACULTY_LEAVE", "ABSENT")).toBeNull();
    expect(studentHistoryStatus("COLLEGE_LEAVE", "PRESENT")).toBeNull();
    expect(studentHistoryStatus("CANCELLED", "ABSENT")).toBeNull();
    expect(studentHistoryStatus("CONDUCTED", "PRESENT")).toBe("PRESENT");
    expect(studentHistoryStatus("CONDUCTED", "ABSENT")).toBe("ABSENT");
  });

  it("orders morning before afternoon and ignores a class that was not conducted", () => {
    const rows = [
      {
        attendanceDate: "2026-10-02",
        dailySlot: "AFTERNOON",
        subjectName: "Daily presence",
        periodLabel: "Afternoon",
      },
      {
        attendanceDate: "2026-10-02",
        dailySlot: "MORNING",
        subjectName: "Daily presence",
        periodLabel: "Morning",
      },
      {
        attendanceDate: "2026-10-03",
        dailySlot: "MORNING",
        subjectName: "Daily presence",
        periodLabel: "Morning",
      },
    ];
    const ordered = [...rows].sort(compareStudentAttendanceHistoryRows);
    expect(ordered.map((row) => `${row.attendanceDate}:${row.dailySlot}`)).toEqual([
      "2026-10-03:MORNING",
      "2026-10-02:MORNING",
      "2026-10-02:AFTERNOON",
    ]);

    const dailyRows = foldStudentDailyPresence(
      [
        {
          attendanceDate: "2026-10-02",
          mode: "TWICE_DAILY",
          dailySlot: "AFTERNOON",
          conductStatus: "CONDUCTED",
          status: "ABSENT",
        },
        {
          attendanceDate: "2026-10-02",
          mode: "TWICE_DAILY",
          dailySlot: "MORNING",
          conductStatus: "NO_CLASS",
          status: "ABSENT",
        },
        {
          attendanceDate: "2026-10-01",
          mode: "TWICE_DAILY",
          dailySlot: "MORNING",
          conductStatus: "CONDUCTED",
          status: "PRESENT",
        },
        {
          attendanceDate: "2026-10-01",
          mode: "PERIOD_WISE",
          dailySlot: null,
          conductStatus: "CONDUCTED",
          status: "ABSENT",
        },
      ],
      14,
    );
    expect(dailyRows).toEqual([
      { attendanceDate: "2026-10-02", morning: null, afternoon: "ABSENT" },
      { attendanceDate: "2026-10-01", morning: "PRESENT", afternoon: null },
    ]);
  });

  it("scopes student session and entry reads to the caller institution and profile", () => {
    const sessions = read("supabase/migrations/20260922180000_academics_attendance_policy_9d.sql");
    const entries = read("supabase/migrations/20260922120100_academics_attendance_foundation.sql");
    expect(sessions).toContain("academic_attendance_sessions_select_student");
    expect(sessions).toContain("institution_id = public.current_app_user_institution_id()");
    expect(sessions).toContain("e.student_profile_id = public.current_student_profile_id()");
    expect(sessions).toContain("e.section_id = academic_attendance_sessions.section_id");
    expect(entries).toContain("student_profile_id = public.current_student_profile_id()");
    expect(entries).toContain("academic_attendance_entries_student_idx");
  });
});
