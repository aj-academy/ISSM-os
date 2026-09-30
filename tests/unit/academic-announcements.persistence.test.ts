import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  canCreateAcademicAnnouncements,
  facultyCanCreateAcademicAnnouncements,
} from "@/lib/academic/announcements-service-contract";
import { validateAcademicAnnouncementCreateInput } from "@/lib/validation/academic-announcements";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const MIGRATION = "supabase/migrations/20260930150000_academics_documents_announcements.sql";

describe("Academic Announcements persistence", () => {
  it("creates academic_announcements with lifecycle RPCs and FORCE RLS", () => {
    const sql = read(MIGRATION);
    expect(sql).toContain("create table public.academic_announcements");
    expect(sql).toContain("'DRAFT'");
    expect(sql).toContain("'PUBLISHED'");
    expect(sql).toContain("'ARCHIVED'");
    expect(sql).toContain("create_academic_announcement");
    expect(sql).toContain("update_academic_announcement_draft");
    expect(sql).toContain("publish_academic_announcement");
    expect(sql).toContain("archive_academic_announcement");
    expect(sql).toContain("alter table public.academic_announcements enable row level security");
    expect(sql).toContain("alter table public.academic_announcements force row level security");
    expect(sql).toContain("grant select on table public.academic_announcements to authenticated");
    expect(sql).not.toMatch(/grant\s+(insert|update|delete)\s+on\s+table\s+public\.academic_announcements/i);
  });

  it("hides draft/archived from faculty/student policies and fans out ANNOUNCEMENT_PUBLISHED", () => {
    const sql = read(MIGRATION);
    expect(sql).toContain("academic_announcements_select_student_published");
    expect(sql).toContain("academic_announcements_select_faculty_published");
    expect(sql).toContain("status = 'PUBLISHED'");
    expect(sql).toContain("ANNOUNCEMENT_PUBLISHED");
    expect(sql).toContain("insert into public.notification_events");
    expect(sql).toContain("insert into public.notifications");
    expect(sql).toContain("academic_announcements_recipient_user_ids");
    expect(sql).not.toMatch(/p_recipient_user_ids/);
  });

  it("keeps faculty create off and wires service READY via RPCs", () => {
    expect(facultyCanCreateAcademicAnnouncements()).toBe(false);
    expect(canCreateAcademicAnnouncements("FACULTY")).toBe(false);
    expect(canCreateAcademicAnnouncements("ACADEMIC_ADMIN")).toBe(true);
    expect(
      validateAcademicAnnouncementCreateInput({
        title: "Hello",
        body: "Body",
        audience: "ALL_ACADEMICS",
      }),
    ).toEqual([]);

    const service = read("src/server/services/academic-announcements/service.ts");
    expect(service).toContain('return "READY"');
    expect(service).toContain("create_academic_announcement");
    expect(service).toContain("publish_academic_announcement");
    expect(service).toContain("update_academic_announcement_draft");
    expect(service).not.toMatch(/createServiceRoleClient|SUPABASE_SECRET_KEY/);
  });
});
