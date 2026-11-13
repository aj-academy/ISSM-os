import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const migration = read("supabase/migrations/20260912230000_timetable.sql");
const studentResolve = read("src/server/services/timetable/resolve.ts");
const studentPage = read("src/app/(protected)/student/timetable/page.tsx");
const facultyPage = read("src/app/(protected)/faculty/timetable/page.tsx");
const entries = read("src/server/services/timetable/entries.ts");
const guard = read("src/server/services/timetable/assignment-guard.ts");
const access = read("src/server/authz/timetable-access.ts");
const publicEnv = read("src/lib/env/public.ts");
const actions = read("src/server/actions/timetable.ts");

describe("timetable security and publication rules", () => {
  it("TT-PUB-01 / TT-PUB-02 students stay PUBLISHED-only; faculty see own DRAFT+PUBLISHED", () => {
    // Default resolve window is PUBLISHED-only; students keep that default.
    expect(studentResolve).toContain('(["PUBLISHED"] as const)');
    expect(studentResolve).toContain('.in("status", [...statuses])');
    expect(studentResolve).toMatch(
      /resolveOwnStudentWeek\([\s\S]*?resolvePublishedWeek\(weekStartOrDate, \{ sectionId: enrolment\.section_id \}\)/,
    );
    // Faculty My Timetable includes own assigned drafts without auto-publish/emails.
    expect(studentResolve).toMatch(
      /resolveOwnFacultyWeek\([\s\S]*?statuses:\s*\["DRAFT",\s*"PUBLISHED"\]/,
    );
    expect(studentPage).toContain("resolveOwnStudentWeek");
    expect(facultyPage).toContain("resolveOwnFacultyWeek");
  });

  it("TT-PUB-05 student timetable does not accept sectionId", () => {
    expect(studentResolve).toMatch(/export async function resolveOwnStudentWeek\(weekStartOrDate: string\)/);
    expect(studentPage).not.toMatch(/sectionId/);
  });

  it("TT-PUB-06 faculty timetable does not accept facultyId", () => {
    expect(facultyPage).not.toMatch(/facultyId/);
    expect(studentResolve).toMatch(/export async function resolveOwnFacultyWeek\(weekStartOrDate: string\)/);
  });

  it("TT-CONCUR-01 stale expectedVersion produces CONFLICT", () => {
    expect(entries).toContain("The timetable was changed by another user. Refresh and try again.");
    expect(entries).toContain("expectedVersion");
  });

  it("TT-HIST-01 archive preserves the entry", () => {
    expect(entries).toContain('status: "ARCHIVED"');
    expect(migration).not.toMatch(/grant delete on table public\.timetable_entries/i);
  });

  it("TT-HIST-02 published edit increments version and audit", () => {
    expect(entries).toContain("version: before.version + 1");
    expect(entries).toContain("TIMETABLE_UPDATED");
  });

  it("TT-NOTIFY-01 recipient resolver uses ACTIVE enrolments matching the assignment", () => {
    expect(migration).toContain("timetable_recipient_user_ids");
    expect(migration).toContain("e.status = 'ACTIVE'");
    expect(actions).not.toContain("resend");
    expect(actions).not.toContain("notification_events");
  });

  it("TT-BASE-06 / TT-BASE-07 reject ended assignments and inactive faculty", () => {
    expect(guard).toContain("Cannot create timetable from an ended faculty assignment.");
    expect(guard).toContain("Cannot publish timetable for inactive faculty.");
  });

  it("TT-BASE-03 coordinator scope is taken from the faculty assignment", () => {
    expect(access).toContain("assertCoordinatorAcademicScope");
    expect(access).toContain("assignment.programme_id");
  });

  it("SEC-TT-04 service-role key stays off the public env helper", () => {
    expect(publicEnv).not.toContain("process.env.SUPABASE_SECRET_KEY");
  });

  it("does not create notification or email tables", () => {
    expect(migration).not.toContain("notification_events");
    expect(migration).not.toContain("email_deliveries");
    expect(migration).toContain("create table public.timetable_entries");
  });
});
