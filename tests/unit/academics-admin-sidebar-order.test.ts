import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  usePathname: () => "/academics/admin",
  useRouter: () => ({ prefetch: () => {} }),
  useSearchParams: () => new URLSearchParams(),
}));

import { IssmSidebarNav } from "@/components/layout/issm-sidebar-nav";
import {
  ACADEMICS_ADMIN_NAV_GROUP_ORDER,
  academicsAdminNavLinks,
} from "@/lib/navigation/academics-admin-links";
import { resolveSidebarLinks } from "@/lib/navigation/resolve-sidebar-links";

describe("Academics Admin sidebar order", () => {
  it("renders Dashboard first, then each group in order, and marks Dashboard active", () => {
    const html = renderToStaticMarkup(
      createElement(IssmSidebarNav, {
        links: academicsAdminNavLinks,
        current: "dashboard",
        accordionGroups: true,
        exclusiveGroups: true,
      }),
    );
    const headings = [...html.matchAll(/<button[^>]*><span>([^<]+)<\/span>/g)].map((match) => match[1]);
    expect(headings).toEqual(["Academic Setup", "Academics", "Access", "Placement", "System"]);
    expect(headings).toEqual([...ACADEMICS_ADMIN_NAV_GROUP_ORDER]);
    expect(html.indexOf("Dashboard")).toBeGreaterThan(-1);
    expect(html.indexOf("Dashboard")).toBeLessThan(html.indexOf("Academic Setup"));
    expect(html.match(/<a[^>]*aria-current="page"[^>]*>/g)).toEqual([
      expect.stringContaining('href="/academics/admin"'),
    ]);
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
      [undefined, "dashboard", "/academics/admin", "LayoutDashboard"],
      ["Academic Setup", "academic", "/academics/admin/academic", "School"],
      ["Academic Setup", "students", "/academics/admin/students", "GraduationCap"],
      ["Academic Setup", "faculty", "/academics/admin/faculty", "UsersRound"],
      ["Academic Setup", "timetable", "/academics/admin/timetable", "CalendarDays"],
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
