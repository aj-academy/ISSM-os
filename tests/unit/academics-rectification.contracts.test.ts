import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { academicsAdminNavLinks } from "@/lib/navigation/academics-admin-links";
import { coordinatorNavLinks, facultyNavLinks } from "@/components/layout/app-nav-links";
import {
  facultyMarksSubnav,
  studentAssessmentsSubnav,
  studentResultsSubnav,
} from "@/lib/academics/role-desk-nav";
import { notificationsHrefFromRoleLabel } from "@/lib/notifications/cta";

function read(rel: string) {
  return readFileSync(resolve(process.cwd(), rel), "utf8");
}

describe("Academics rectification contracts", () => {
  it("separates Marks, Assessments, and Reports navigation across roles", () => {
    expect(academicsAdminNavLinks.find((l) => l.key === "reports")?.href).toBe(
      "/academics/admin/reports",
    );
    expect(coordinatorNavLinks.find((l) => l.key === "reports")?.href).toBe(
      "/academics/coordinator/reports",
    );
    expect(facultyMarksSubnav().some((i) => i.kind === "link" && i.href === "/academics/faculty/marks/reports")).toBe(
      true,
    );
    expect(studentAssessmentsSubnav().some((i) => i.kind === "link" && i.href.includes("/results"))).toBe(
      false,
    );
    expect(studentResultsSubnav().some((i) => i.kind === "link" && i.href === "/academics/student/results")).toBe(
      true,
    );
  });

  it("allows MODULE_ADMIN, SUPER_ADMIN, and GLOBAL_SUPER_ADMIN on Import Students", () => {
    const page = read("src/app/(protected)/academics/admin/students/import/page.tsx");
    expect(page).toContain('"MODULE_ADMIN"');
    expect(page).toContain('"SUPER_ADMIN"');
    expect(page).toContain('"GLOBAL_SUPER_ADMIN"');
    const templateRoute = read(
      "src/app/(protected)/academics/admin/students/import/template/route.ts",
    );
    expect(templateRoute).toContain("requireAcademicRole");
  });

  it("removes visible standalone heading from AcademicsDeskPageChrome and back buttons from all Student pages", () => {
    const chrome = read("src/components/academics/desk/academics-desk-page-chrome.tsx");
    expect(chrome).toContain('<h1 className="sr-only">{title}</h1>');
    expect(chrome).not.toContain("<AdmissionsPageHeader");

    const studentPages = [
      "src/app/(protected)/student/page.tsx",
      "src/app/(protected)/student/announcements/page.tsx",
      "src/app/(protected)/student/assessments/page.tsx",
      "src/app/(protected)/student/assessments/[id]/page.tsx",
      "src/app/(protected)/student/attendance/page.tsx",
      "src/app/(protected)/student/documents/page.tsx",
      "src/app/(protected)/student/notifications/page.tsx",
      "src/app/(protected)/student/profile/page.tsx",
      "src/app/(protected)/student/results/page.tsx",
      "src/app/(protected)/student/results/[assessmentId]/page.tsx",
      "src/app/(protected)/student/teaching-materials/page.tsx",
      "src/app/(protected)/student/timetable/page.tsx",
    ];
    for (const file of studentPages) {
      const src = read(file);
      expect(src, file).toContain("showBack={false}");
      expect(src, file).not.toContain("AcademicBackLink");
    }
  });

  it("preserves Faculty Documents beside Teaching Materials and secures Teaching Materials actions", () => {
    expect(facultyNavLinks.find((l) => l.key === "documents")?.href).toBe(
      "/academics/faculty/documents",
    );
    expect(facultyNavLinks.find((l) => l.key === "teaching-materials")?.href).toBe(
      "/academics/faculty/teaching-materials",
    );
    const nextConfig = read("next.config.ts");
    expect(nextConfig).not.toContain('source: "/academics/faculty/documents"');

    const tmActions = read("src/server/actions/academic-teaching-materials.ts");
    expect(tmActions).toContain("requireAcademicRole");
    expect(tmActions).toContain("requireActiveUser");
  });

  it("supports Module Admin notification bell and required Faculty profile phone", () => {
    expect(notificationsHrefFromRoleLabel("Module Admin")).toBe("/academics/admin/notifications");
    const bell = read("src/components/notifications/notification-bell.tsx");
    expect(bell).toContain("/api/academics/notifications/unread-count");

    const facultyService = read("src/server/services/faculty-management/faculty.ts");
    expect(facultyService).toContain("required: true");
    expect(facultyService).not.toContain("Completed faculty profiles are locked");

    const facultyForm = read("src/components/people/faculty-self-profile-form.tsx");
    expect(facultyForm).toContain("Edit Profile");
    expect(facultyForm).toContain("Save Changes");
    expect(facultyForm).toContain("Cancel");

    const marksHub = read("src/components/academic-marks/marks-hub-view.tsx");
    expect(marksHub).toContain("Import Marks");
    expect(marksHub).toContain("Download Excel Template");
    expect(marksHub).not.toContain("Enter Marks");
    expect(marksHub).not.toContain("Manage Saved Marks");
    expect(marksHub).toContain("MarksStandaloneRegisterPanel");

    const standalone = read("src/components/academic-marks/marks-standalone-register-panel.tsx");
    expect(standalone).toContain("hidden: true");
  });
});
