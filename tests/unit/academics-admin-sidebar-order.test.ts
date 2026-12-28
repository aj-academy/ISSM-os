import { describe, expect, it } from "vitest";

import {
  ACADEMICS_ADMIN_NAV_GROUP_ORDER,
  academicsAdminNavLinks,
} from "@/lib/navigation/academics-admin-links";
import { resolveSidebarLinks } from "@/lib/navigation/resolve-sidebar-links";

function renderedGroupOrder(links: { group?: string }[]) {
  const order: string[] = [];
  for (const link of links) {
    const label = link.group ?? "Menu";
    if (!order.includes(label)) order.push(label);
  }
  return order;
}

describe("Academics Admin sidebar group order", () => {
  it("renders Academic Setup, Academics, Access, Placement, System in that order", () => {
    expect(renderedGroupOrder(academicsAdminNavLinks)).toEqual([
      "Academic Setup",
      "Academics",
      "Access",
      "Placement",
      "System",
    ]);
    expect(renderedGroupOrder(academicsAdminNavLinks)).toEqual([...ACADEMICS_ADMIN_NAV_GROUP_ORDER]);
  });

  it("keeps each group's links contiguous so no group is split", () => {
    const groups = academicsAdminNavLinks.map((link) => link.group);
    for (const group of ACADEMICS_ADMIN_NAV_GROUP_ORDER) {
      const first = groups.indexOf(group);
      const last = groups.lastIndexOf(group);
      expect(groups.slice(first, last + 1).every((value) => value === group)).toBe(true);
    }
  });

  it("preserves every Academics Admin link, href, icon and group", () => {
    expect(
      academicsAdminNavLinks.map((link) => [link.group, link.key, link.href, link.icon]),
    ).toEqual([
      ["Academic Setup", "academic", "/academics/admin/academic", "School"],
      ["Academic Setup", "students", "/academics/admin/students", "GraduationCap"],
      ["Academic Setup", "faculty", "/academics/admin/faculty", "UsersRound"],
      ["Academic Setup", "timetable", "/academics/admin/timetable", "CalendarDays"],
      ["Academics", "dashboard", "/academics/admin", "LayoutDashboard"],
      ["Academics", "attendance", "/academics/admin/attendance", "ClipboardCheck"],
      ["Academics", "assessments", "/academics/admin/assessments", "FileCheck2"],
      ["Academics", "marks", "/academics/admin/marks", "ChartNoAxesColumnIncreasing"],
      ["Academics", "documents", "/academics/admin/documents", "FolderOpen"],
      ["Academics", "reports", "/academics/admin/reports", "ChartNoAxesCombined"],
      ["Access", "scopes", "/academics/admin/scopes", "UserPlus"],
      ["Placement", "placement-data", "/academics/admin/placement-data", "BriefcaseBusiness"],
      ["System", "notifications", "/academics/admin/notifications", "Bell"],
    ]);
  });

  it("serves the ordered links to every Academics admin role label", () => {
    for (const roleLabel of ["Admin", "Super Admin", "Module Admin"]) {
      expect(resolveSidebarLinks(roleLabel, "ACADEMICS")).toBe(academicsAdminNavLinks);
    }
  });
});
