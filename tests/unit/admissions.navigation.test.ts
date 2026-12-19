import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  ADMISSIONS_BOTTOM_NAV_PREFERRED_KEYS,
  buildAdmissionsNavLinksForRole,
  compactAdmissionsNavLabel,
  groupAdmissionsNavLinks,
  selectAdmissionsBottomNavItems,
} from "@/lib/navigation/admissions-nav-model";
import { resolveActiveKey } from "@/lib/navigation/resolve-active-key";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("admissions premium navigation model", () => {
  it("builds counsellor links with CRM destinations and without management hubs", () => {
    const links = buildAdmissionsNavLinksForRole("Counsellor");
    const keys = links.map((l) => l.key);
    expect(keys).toContain("dashboard");
    expect(keys).toContain("leads");
    expect(keys).toContain("work");
    expect(keys).toContain("applications");
    expect(keys).not.toContain("team");
    expect(keys).not.toContain("integrations");
  });

  it("includes operations for Admissions Manager and team hub only for module admins", () => {
    const manager = buildAdmissionsNavLinksForRole("Admissions Manager").map((l) => l.key);
    expect(manager).toContain("integrations");
    expect(manager).toContain("settings");
    expect(manager).not.toContain("team");

    const admin = buildAdmissionsNavLinksForRole("Admin").map((l) => l.key);
    expect(admin).toContain("team");
    expect(admin).toContain("vendors");
  });

  it("omits unauthorized bottom-nav shortcuts for interview panel members", () => {
    const links = buildAdmissionsNavLinksForRole("Interview Panel Member");
    const bottom = selectAdmissionsBottomNavItems(links);
    const keys = bottom.map((item) => (item.kind === "more" ? "more" : item.link.key));
    expect(keys).toContain("dashboard");
    expect(keys).toContain("applications");
    expect(keys).not.toContain("leads");
    expect(keys).not.toContain("work");
    expect(keys.at(-1)).toBe("more");
    expect(keys.length).toBeLessThanOrEqual(5);
  });

  it("keeps preferred bottom keys ordered when authorized", () => {
    const links = buildAdmissionsNavLinksForRole("Counsellor");
    const bottom = selectAdmissionsBottomNavItems(links);
    const linkKeys = bottom.filter((i) => i.kind === "link").map((i) => (i.kind === "link" ? i.link.key : ""));
    expect(linkKeys).toEqual([...ADMISSIONS_BOTTOM_NAV_PREFERRED_KEYS]);
  });

  it("groups links without inventing empty sections", () => {
    const groups = groupAdmissionsNavLinks(buildAdmissionsNavLinksForRole("Counsellor"));
    expect(groups.map((g) => g.label)).toContain("Overview");
    expect(groups.map((g) => g.label)).toContain("CRM");
    expect(groups.every((g) => g.items.length > 0)).toBe(true);
  });

  it("resolves active keys from the live pathname", () => {
    const links = buildAdmissionsNavLinksForRole("Counsellor");
    expect(resolveActiveKey(links, "dashboard", "/admissions/work", "")).toBe("work");
    expect(resolveActiveKey(links, "dashboard", "/admissions/leads/abc", "")).toBe("leads");
  });

  it("compacts long labels for dense chrome", () => {
    const work = buildAdmissionsNavLinksForRole("Counsellor").find((l) => l.key === "work")!;
    expect(compactAdmissionsNavLabel(work)).toBe("My Work");
  });
});

describe("admissions premium navigation components", () => {
  it("wires premium desktop sidebar in shell and mobile nav only through AdmissionsAppFrame", () => {
    const index = read("src/components/admissions/nav/index.ts");
    const chrome = read("src/components/layout/admissions-chrome.tsx");
    const shell = read("src/components/layout/issm-app-shell.tsx");
    expect(index).toContain("AdmissionsSidebar");
    expect(index).toContain("AdmissionsMobileNavigation");
    expect(index).toContain("AdmissionsNavigationSearchTrigger");
    expect(index).toContain("AdmissionsInstitutionContext");
    expect(chrome).toContain("AdmissionsMobileNavigation");
    expect(chrome).toContain("issm-adm-frame-with-mobile-nav");
    expect(shell).toContain("AdmissionsSidebar");
    expect(shell).toContain("embedded");
    expect(shell).not.toContain("AdmissionsMobileBottomNav");
  });

  it("marks active destinations accessibly and restores focus on drawer close", () => {
    const item = read("src/components/admissions/nav/sidebar-nav-item.tsx");
    const drawer = read("src/components/admissions/nav/mobile-nav-drawer.tsx");
    const bottom = read("src/components/admissions/nav/mobile-bottom-nav.tsx");
    expect(item).toContain('aria-current={active ? "page" : undefined}');
    expect(bottom).toContain('aria-current={active ? "page" : undefined}');
    expect(drawer).toContain("Escape");
    expect(drawer).toContain("previouslyFocused");
    expect(drawer).toContain('role="dialog"');
  });

  it("does not optimistic-highlight a clicked nav item while another stays active", () => {
    const item = read("src/components/admissions/nav/sidebar-nav-item.tsx");
    const shellNav = read("src/components/layout/issm-sidebar-nav.tsx");
    expect(item).not.toContain("clickedPending");
    expect(item).not.toContain("active || pending");
    expect(shellNav).not.toContain("pendingNav");
    expect(shellNav).toContain("active && \"issm-nav-btn-active\"");
  });

  it("truncates long institution names and documents no client institution switch", () => {
    const institution = read("src/components/admissions/nav/institution-context.tsx");
    expect(institution).toContain("issm-adm-truncate-name");
    expect(institution).toContain("Does not perform switching");
    expect(institution).not.toContain("institution_id");
  });

  it("adds safe-area bottom nav CSS and suppresses duplicate shell mobile drawer", () => {
    const css = read("src/app/globals.css");
    expect(css).toContain(".issm-adm-mobile-bottom-nav");
    expect(css).toContain("safe-area-inset-bottom");
    expect(css).toContain(".issm-adm-lead-sticky-actions");
    expect(css).toContain(
      '.issm-adm-frame-with-mobile-nav .issm-shell-admissions .issm-nav-toggle',
    );
  });

  it("surfaces navigation preview inside the gated design-system showcase", () => {
    const showcase = read("src/components/admissions/design-system-showcase.tsx");
    expect(showcase).toContain("AdmissionsNavigationPreview");
  });
});
