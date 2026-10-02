import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  coordinatorNavLinks,
  facultyNavLinks,
  studentNavLinks,
} from "@/components/layout/app-nav-links";
import { academicsAdminNavLinks } from "@/lib/navigation/academics-admin-links";
import { placementsAdminNavLinks } from "@/lib/navigation/module-links";
import type { NavLink } from "@/lib/navigation/types";

/** Same feature key → same Lucide icon name across Academics roles. */
const FEATURE_ICON: Record<string, string> = {
  dashboard: "LayoutDashboard",
  students: "GraduationCap",
  enrolments: "GraduationCap",
  faculty: "UsersRound",
  timetable: "CalendarDays",
  attendance: "ClipboardCheck",
  assessments: "FileCheck2",
  marks: "ChartNoAxesColumnIncreasing",
  results: "ChartNoAxesColumnIncreasing",
  documents: "FolderOpen",
  announcements: "Megaphone",
  notifications: "Bell",
  mappings: "Network",
  profile: "CircleUser",
  "placement-companies": "Building2",
  "placement-drives": "BriefcaseBusiness",
};

function assertLucideIcons(links: NavLink[], role: string) {
  for (const link of links) {
    expect(link.icon, `${role}:${link.key} missing icon`).toBeTruthy();
    expect(link.icon!.length, `${role}:${link.key} still using glyph`).toBeGreaterThan(2);
    const expected = FEATURE_ICON[link.key];
    if (expected) {
      expect(link.icon, `${role}:${link.key}`).toBe(expected);
    }
  }
}

describe("Academics Lucide sidebar icon alignment", () => {
  it("Admin / Coordinator / Faculty / Student use Lucide icon names", () => {
    assertLucideIcons(academicsAdminNavLinks, "Admin");
    assertLucideIcons(coordinatorNavLinks, "Coordinator");
    assertLucideIcons(facultyNavLinks, "Faculty");
    assertLucideIcons(studentNavLinks, "Student");
  });

  it("Placement shortcut icons match Placements module", () => {
    const companies = academicsAdminNavLinks.find((l) => l.key === "placement-companies");
    const drives = academicsAdminNavLinks.find((l) => l.key === "placement-drives");
    expect(companies?.icon).toBe(
      placementsAdminNavLinks.find((l) => l.key === "placement-companies")?.icon,
    );
    expect(drives?.icon).toBe(
      placementsAdminNavLinks.find((l) => l.key === "placement-drives")?.icon,
    );
  });

  it("shared renderer uses h-4 w-4 and strokeWidth 1.75", () => {
    const src = readFileSync("src/components/layout/admissions-nav-icon.tsx", "utf8");
    expect(src).toContain('className={cn("h-4 w-4 shrink-0"');
    expect(src).toContain("strokeWidth={1.75}");
    expect(src).toContain("aria-hidden");
  });
});
