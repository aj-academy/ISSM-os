import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  placementsAdminNavLinks,
  placementsCoordinatorNavLinks,
  placementsNavLinks,
  placementsStudentNavLinks,
} from "@/lib/navigation/module-links";
import { resolveSidebarLinks } from "@/lib/navigation/resolve-sidebar-links";
import { DRIVE_WORKSPACE_TABS } from "@/lib/placement/drive-workspace-nav";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("placement Academics shell alignment (post Phase 9)", () => {
  const shell = read("src/components/layout/dashboard-shell.tsx");
  const appShell = read("src/components/layout/issm-app-shell.tsx");
  const css = read("src/app/globals.css");
  const layout = read("src/app/(protected)/placements/layout.tsx");
  const dashboard = read("src/app/(protected)/placements/dashboard/page.tsx");
  const staffSummary = read("src/components/placement/placement-role-summaries.tsx");
  const studentDashboard = read("src/components/placement/student-placement-dashboard.tsx");
  const studentSelection = read(
    "src/components/placement/student-my-selection-status-workspace.tsx",
  );
  const driveNav = read("src/lib/placement/drive-workspace-nav.ts");
  const moduleLinks = read("src/lib/navigation/module-links.ts");

  it("1-2. Placement uses Academics-style ops chrome without application top bar", () => {
    expect(shell).toContain("placementsOpsChrome");
    expect(shell).toContain('chrome={opsChrome ? "academic-admin" : "default"}');
    expect(appShell).toContain('chrome === "academic-admin"');
    expect(appShell).toContain("issm-brand-logo-only");
    expect(appShell).toContain("{academicAdminChrome ? null : (");
    expect(appShell).toContain("issm-topbar");
    expect(layout).not.toContain("issm-topbar");
  });

  it("3-4. logo-only sidebar header with no Placement wording near logo", () => {
    expect(appShell).toContain("IssmLogo");
    expect(appShell).toContain("issm-brand-logo-only");
    expect(appShell).toContain("{academicAdminChrome ? null : (");
    expect(css).toContain(".issm-brand-logo-only");
    expect(shell).not.toContain('productLabel="Placement');
  });

  it("5-8. bottom identity, role, and Sign out; no duplicate top Sign out under ops chrome", () => {
    expect(appShell).toContain("issm-side-user");
    expect(appShell).toContain("{userName}");
    expect(appShell).toContain("{roleLabel}");
    expect(appShell).toContain("placementsCollapsed");
    expect(appShell).toContain("<SignOutButton");
    // Admissions sign-out lives in embedded AdmissionsSidebar footer; ops chrome keeps side-user SignOut.
    expect(appShell).toContain("academicAdminChrome ? (");
    expect(appShell).toContain("AdmissionsSidebar");
    // Topbar Sign out is suppressed for Admissions (sidebar-only).
    expect(appShell).toContain("{!admissionsShell ? (");
  });

  it("9-13. Head / Coordinator / Student navigation remain correct without role destinations", () => {
    expect(resolveSidebarLinks("Placement Head", "PLACEMENTS").map((l) => l.label)).toEqual([
      "Dashboard",
      "Student Data",
      "Companies",
      "Placement Drives",
      "Offers & Joining",
      "Reports",
      "Team",
    ]);
    expect(resolveSidebarLinks("Placement Coordinator", "PLACEMENTS").map((l) => l.label)).toEqual([
      "Dashboard",
      "Student Data",
      "Companies",
      "Placement Drives",
      "Offers & Joining",
      "Reports",
    ]);
    expect(resolveSidebarLinks("Student", "PLACEMENTS").map((l) => l.label)).toEqual([
      "Dashboard",
      "Opportunities",
      "My Placement Journey",
      "Offers",
    ]);
    expect(placementsAdminNavLinks.some((l) => /Placement Head/i.test(l.label))).toBe(false);
    expect(placementsCoordinatorNavLinks.some((l) => /^Coordinator$/i.test(l.label))).toBe(false);
    expect(placementsStudentNavLinks.some((l) => /Final Selection/i.test(l.label))).toBe(false);
  });

  it("14-15. Drive children stay in Drive Workspace; student Final Selection stays under My Selection Status", () => {
    expect(DRIVE_WORKSPACE_TABS.map((t) => t.key)).toEqual([
      "overview",
      "eligibility",
      "registrations",
      "attendance",
      "assessments",
      "selection-stages",
      "interviews",
      "final-selection",
      "offers",
      "joining",
    ]);
    expect(driveNav).toContain('key: "final-selection"');
    expect(driveNav).toContain('key: "offers"');
    expect(driveNav).toContain('key: "joining"');
    expect(moduleLinks).not.toMatch(/My Final Selection|Offer Letter/i);
    const selectionPage = read(
      "src/app/(protected)/placements/my-selection-status/page.tsx",
    );
    expect(selectionPage).toContain("listStudentOwnPlacementFinalSelection");
    expect(studentSelection).toContain("DriveFinalSelectionSection");
  });

  it("16. staff Offers & Joining is operational; student Offers stay separate", () => {
    expect(placementsAdminNavLinks.some((l) => l.key === "placement-offers" && l.label === "Offers & Joining")).toBe(
      true,
    );
    expect(placementsCoordinatorNavLinks.some((l) => l.href === "/placements/offers")).toBe(true);
    expect(placementsNavLinks.some((l) => /offer|joining/i.test(l.label))).toBe(false);
    expect(placementsStudentNavLinks.some((l) => l.key === "my-offers")).toBe(true);
    expect(placementsStudentNavLinks.some((l) => l.label === "Offers")).toBe(true);
    expect(placementsStudentNavLinks.some((l) => /joining/i.test(l.key))).toBe(false);
    expect(placementsStudentNavLinks.some((l) => /joining/i.test(l.label))).toBe(false);
  });

  it("17-19. Head / Coordinator / Student dashboard internals preserved", () => {
    expect(dashboard).toContain("PlacementStaffSummaryCards");
    expect(dashboard).toContain("StudentPlacementDashboard");
    expect(dashboard).toContain('variant={isCoordinator && !isPlacementHead ? "coordinator" : "head"}');
    expect(staffSummary).toContain("View drives");
    expect(staffSummary).toContain("View companies");
    expect(staffSummary).toContain("companyTotal");
    expect(staffSummary).toContain("#E31E24");
    expect(studentDashboard).toContain("StudentPaletteScope");
    // Shell alignment must not rewrite dashboard components.
    expect(staffSummary).not.toContain("DashboardShell");
    expect(studentDashboard).not.toContain("DashboardShell");
  });

  it("20-21. Placement ops chrome roles and guards remain page-owned", () => {
    expect(shell).toContain('roleLabel === "Placement Head"');
    expect(shell).toContain('roleLabel === "Placement Coordinator"');
    expect(shell).toContain('module === "PLACEMENTS"');
    expect(dashboard).toContain('guardModuleRoute("PLACEMENTS")');
    expect(dashboard).toContain("hasModuleAdminFor");
    expect(dashboard).toContain("PLACEMENT_COORDINATOR");
  });

  it("24. mobile sidebar uses shared off-canvas drawer for every shell variant", () => {
    const mobile = css.slice(css.indexOf("@media (max-width: 1024px)"));
    expect(mobile).toContain('data-nav-open="true"');
    expect(mobile).toContain("min(300px, 82vw)");
    expect(mobile).toContain(".issm-shell-placements .issm-sidebar");
    expect(mobile).toContain(".issm-shell-academics .issm-sidebar");
    expect(mobile).toContain(".issm-mobile-topbar");
    expect(mobile).toMatch(/\.issm-sidebar > \.min-h-0\s*\{[^}]*overflow-y:\s*auto;/);
    expect(mobile).toMatch(/\.issm-side-user\s*\{[^}]*flex-shrink:\s*0;/);
    expect(mobile).not.toMatch(/max-height:\s*40dvh/);
    expect(mobile).not.toMatch(/height:\s*min\(100dvh, max\(40dvh, 22rem\)\)/);
    expect(appShell).toContain("issm-mobile-topbar");
    expect(appShell).toContain("issm-nav-toggle");
    expect(appShell).toMatch(
      /min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain scrollbar-hidden[\s\S]*className="issm-side-user"/,
    );
    expect(appShell).toContain('data-issm-sidebar-scroll="module"');
  });

  it("hides the Placement document scrollbar without clipping page scroll", () => {
    expect(css).toMatch(
      /html:has\(\.issm-shell-placements\),\s*body:has\(\.issm-shell-placements\),[\s\S]*?scrollbar-width:\s*none;[^}]*-ms-overflow-style:\s*none;/,
    );
    expect(css).toMatch(
      /html:has\(\.issm-shell-placements\)::-webkit-scrollbar,\s*body:has\(\.issm-shell-placements\)::-webkit-scrollbar,[\s\S]*?display:\s*none;/,
    );
    expect(css).not.toMatch(/\.issm-shell-placements \.issm-sidebar > \.min-h-0::-webkit-scrollbar\s*\{[^}]*display:\s*block/);
    expect(css).not.toMatch(
      /html:has\(\.issm-shell-placements\)[\s\S]{0,180}overflow:\s*hidden/,
    );
    expect(css).not.toMatch(/html:has\(\.issm-shell-academics\)/);
    expect(css).not.toMatch(/html:has\(\.issm-shell-admissions\)[\s\S]{0,120}scrollbar-width:\s*none/);
  });

  it("22-23. Placement shell density matches Academics frame without table compaction", () => {
    expect(css).toContain(".issm-shell-placements");
    expect(css).toMatch(/\.issm-shell-placements\s*\{[\s\S]*222px/);
    expect(css).toMatch(/\.issm-shell-placements \.issm-content\s*\{[\s\S]*padding:\s*14px 16px/);
    // Academics table compaction stays Academics-scoped.
    expect(css).toMatch(
      /\.issm-shell-academics \.issm-table-wrap th[\s\S]*padding:\s*8px 10px/,
    );
    expect(css).not.toMatch(/\.issm-shell-placements \.issm-table-wrap/);
    expect(appShell).toContain("issm-shell-placements");
  });
});
