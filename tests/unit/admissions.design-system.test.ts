import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  ADMISSIONS_ICONS,
  contrastRatio,
  ISSM_CONTRAST_PAIRS,
  ISSM_PREMIUM_PALETTE,
  ISSM_SEMANTIC_TOKENS,
  meetsWcagAa,
} from "@/lib/admissions/design-system";
import { ADMISSIONS_STATUS_KINDS } from "@/components/admissions/ui/status-kind";
import { ADMISSIONS_BUTTON_HIERARCHY } from "@/components/admissions/ui/button-hierarchy";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("admissions premium design system — tokens", () => {
  it("keeps CSS token values aligned with the JS palette catalog", () => {
    const css = read("src/app/globals.css");
    expect(css).toContain(`--issm-brand: ${ISSM_PREMIUM_PALETTE.accent}`);
    expect(css).toContain(`--issm-navy: ${ISSM_PREMIUM_PALETTE.navy}`);
    expect(css).toContain(`--issm-bg: ${ISSM_PREMIUM_PALETTE.canvas}`);
    expect(css).toContain(`--issm-ink: ${ISSM_PREMIUM_PALETTE.ink}`);
    expect(css).toContain(`--issm-muted: ${ISSM_PREMIUM_PALETTE.muted}`);
    expect(css).toContain(`--issm-green: ${ISSM_PREMIUM_PALETTE.success}`);
    expect(css).toContain(`--issm-amber: ${ISSM_PREMIUM_PALETTE.warning}`);
    expect(css).toContain(`--issm-danger: ${ISSM_PREMIUM_PALETTE.error}`);
    expect(css).toContain("--issm-adm-body: 14px");
    expect(css).toContain("--issm-adm-kpi:");
    expect(css).toContain("--issm-focus-ring:");
    expect(css).toContain("prefers-reduced-motion");
  });

  it("meets WCAG 2.2 AA for documented text pairings", () => {
    for (const pair of ISSM_CONTRAST_PAIRS) {
      const ratio = contrastRatio(pair.fg, pair.bg);
      expect(ratio, pair.name).toBeGreaterThanOrEqual(pair.min);
      expect(meetsWcagAa(pair.fg, pair.bg)).toBe(true);
    }
  });

  it("exposes semantic token maps for colour, type, space, and size", () => {
    expect(ISSM_SEMANTIC_TOKENS.color.action).toContain("--issm-brand");
    expect(ISSM_SEMANTIC_TOKENS.typography.body).toContain("--issm-adm-body");
    expect(ISSM_SEMANTIC_TOKENS.space[4]).toContain("--issm-adm-space-4");
    expect(ISSM_SEMANTIC_TOKENS.size.touch).toContain("--issm-adm-touch");
  });
});

describe("admissions premium design system — primitives", () => {
  it("exports Prompt 02 primitives from the admissions UI barrel", () => {
    const index = read("src/components/admissions/ui/index.ts");
    expect(index).toContain("AdmissionsLoadingButton");
    expect(index).toContain("AdmissionsSummaryCard");
    expect(index).toContain("AdmissionsActionCard");
    expect(index).toContain("AdmissionsKpiGrid");
    expect(index).toContain("AdmissionsFormGrid");
    expect(index).toContain("AdmissionsFilterPanel");
    expect(index).toContain("AdmissionsFilterTrigger");
    expect(index).toContain("AdmissionsFilterDateRange");
    expect(index).toContain("AdmissionsBreadcrumbs");
    expect(index).toContain("AdmissionsConfirmDialog");
    expect(index).toContain("AdmissionsStatusKindBadge");
  });

  it("defines status kinds with text labels for every tone", () => {
    expect(ADMISSIONS_STATUS_KINDS).toContain("NEW");
    expect(ADMISSIONS_STATUS_KINDS).toContain("DISABLED");
    const kind = read("src/components/admissions/ui/status-kind.tsx");
    expect(kind).toContain("AdmissionsStatusBadge");
    expect(kind).toContain("label:");
  });

  it("maps Lucide icons for common admissions actions", () => {
    expect(ADMISSIONS_ICONS.dashboard).toBeTruthy();
    expect(ADMISSIONS_ICONS.leads).toBeTruthy();
    expect(ADMISSIONS_ICONS.message).toBeTruthy();
    expect(ADMISSIONS_ICONS.integrations).toBeTruthy();
    expect(Object.keys(ADMISSIONS_ICONS).length).toBeGreaterThanOrEqual(18);
  });

  it("documents primary/secondary/outline/ghost/destructive hierarchy", () => {
    expect(ADMISSIONS_BUTTON_HIERARCHY.primary).toBe("default");
    expect(ADMISSIONS_BUTTON_HIERARCHY.secondary).toBe("navy");
    expect(ADMISSIONS_BUTTON_HIERARCHY.outline).toBe("outline");
    expect(ADMISSIONS_BUTTON_HIERARCHY.tertiary).toBe("ghost");
    expect(ADMISSIONS_BUTTON_HIERARCHY.destructive).toBe("destructive");
  });

  it("gates the design-system showcase away from unrestricted production access", () => {
    const page = read("src/app/(protected)/admissions/design-system/page.tsx");
    expect(page).toContain("ALLOW_DESIGN_SYSTEM_SHOWCASE");
    expect(page).toContain('process.env.NODE_ENV === "production"');
    expect(page).toContain("notFound()");
    expect(page).toContain("guardAdmissionsStaffRoute");
    expect(page).toContain("canManageLeadOps");
    const nav = read("src/lib/navigation/module-links.ts");
    expect(nav).not.toContain("/admissions/design-system");
  });

  it("provides a filter-panel foundation with mobile sheet + desktop panel behaviour", () => {
    const panel = read("src/components/admissions/ui/filter-panel.tsx");
    expect(panel).toContain("issm-adm-filter-panel");
    expect(panel).toContain("safe-area-inset-bottom");
    expect(panel).toContain("onReset");
    expect(panel).toContain("onApply");
    expect(panel).toContain('role="dialog"');
    expect(panel).toContain("Escape");
  });
});
