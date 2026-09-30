import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  ACADEMIC_ANNOUNCEMENTS_DEFERRED_MESSAGE,
  canCreateAcademicAnnouncements,
  facultyCanCreateAcademicAnnouncements,
} from "@/lib/academic/announcements-service-contract";
import {
  announcementAudienceSupportedWithoutSchema,
  buildAnnouncementPublishedIntent,
} from "@/lib/academic/announcement-notifications";
import { announcementsComposeEnabled } from "@/lib/academic/announcements-ui";
import { validateAcademicAnnouncementCreateInput } from "@/lib/validation/academic-announcements";
import { academicsAdminNavLinks } from "@/lib/navigation/academics-admin-links";
import {
  coordinatorNavLinks,
  facultyNavLinks,
  studentNavLinks,
} from "@/components/layout/app-nav-links";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("Academic Announcements foundation", () => {
  it("adds Announcements routes and nav for all academic roles", () => {
    expect(academicsAdminNavLinks.find((l) => l.key === "announcements")?.href).toBe(
      "/academics/admin/announcements",
    );
    expect(coordinatorNavLinks.find((l) => l.key === "announcements")?.href).toBe(
      "/academics/coordinator/announcements",
    );
    expect(facultyNavLinks.find((l) => l.key === "announcements")?.href).toBe(
      "/academics/faculty/announcements",
    );
    expect(studentNavLinks.find((l) => l.key === "announcements")?.href).toBe(
      "/academics/student/announcements",
    );
    for (const file of [
      "src/app/(protected)/academics/admin/announcements/page.tsx",
      "src/app/(protected)/coordinator/announcements/page.tsx",
      "src/app/(protected)/faculty/announcements/page.tsx",
      "src/app/(protected)/student/announcements/page.tsx",
    ]) {
      expect(read(file)).toContain("AnnouncementsWorkspace");
    }
  });

  it("restricts create/publish roles and keeps faculty create off", () => {
    expect(canCreateAcademicAnnouncements("ACADEMIC_ADMIN")).toBe(true);
    expect(canCreateAcademicAnnouncements("FACULTY_COORDINATOR")).toBe(true);
    expect(canCreateAcademicAnnouncements("FACULTY")).toBe(false);
    expect(canCreateAcademicAnnouncements("STUDENT")).toBe(false);
    expect(facultyCanCreateAcademicAnnouncements()).toBe(false);
    expect(announcementsComposeEnabled("UNAVAILABLE", true)).toBe(false);
    expect(announcementAudienceSupportedWithoutSchema("ALL_ACADEMICS")).toBe(false);
  });

  it("validates create input and refuses fake publish persistence", () => {
    expect(
      validateAcademicAnnouncementCreateInput({
        title: "Welcome",
        body: "Classes resume Monday.",
        audience: "ALL_ACADEMICS",
      }),
    ).toEqual([]);
    expect(
      validateAcademicAnnouncementCreateInput({
        title: "",
        body: "x",
        audience: "PROGRAMME",
      }).some((i) => i.field === "title" || i.field === "audienceScopeId"),
    ).toBe(true);

    const intent = buildAnnouncementPublishedIntent({
      title: " Notice ",
      body: " Body ",
      audience: "STUDENTS",
    });
    expect(intent.eventKey).toBe("ANNOUNCEMENT_PUBLISHED");
    expect(intent.title).toBe("Notice");

    const service = read("src/server/services/academic-announcements/service.ts");
    expect(service).toContain('return "UNAVAILABLE"');
    expect(service).toContain("ANNOUNCEMENTS_UNAVAILABLE");
    expect(service).toContain("ANNOUNCEMENTS_FORBIDDEN");
    expect(service).toContain("ACADEMIC_ANNOUNCEMENTS_DEFERRED_MESSAGE");
    expect(ACADEMIC_ANNOUNCEMENTS_DEFERRED_MESSAGE).toMatch(/not available/i);
    expect(service).toContain("items: []");
    expect(service).not.toMatch(/mockAnnouncement|fake publish/i);

    const ui = read("src/components/academic-announcements/announcements-workspace.tsx");
    expect(ui).toContain('data-compose-state="disabled"');
    expect(ui).not.toMatch(/Announcement published|mock announcement/i);
  });
});
