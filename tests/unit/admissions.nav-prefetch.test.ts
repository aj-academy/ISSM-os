import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  prefetchAdmissionsHref,
  shouldPrefetchAdmissionsHref,
} from "@/lib/navigation/admissions-prefetch";

const ROOT = path.resolve(__dirname, "../..");

function read(rel: string) {
  return readFileSync(path.join(ROOT, rel), "utf8");
}

describe("Admissions navigation prefetch + soft pending", () => {
  it("marks triage routes including duplicates for priority intent warm", () => {
    expect(shouldPrefetchAdmissionsHref("/admissions/dashboard")).toBe(true);
    expect(shouldPrefetchAdmissionsHref("/admissions/leads")).toBe(true);
    expect(shouldPrefetchAdmissionsHref("/admissions/duplicates")).toBe(true);
    expect(shouldPrefetchAdmissionsHref("/admissions/imports")).toBe(true);
    expect(shouldPrefetchAdmissionsHref("/admissions/leads/abc")).toBe(false);
  });

  it("prefetches only on deliberate pointer-down, never viewport, hover, or focus", () => {
    const sidebar = read("src/components/admissions/nav/sidebar-nav-item.tsx");
    const mobile = read("src/components/admissions/nav/mobile-bottom-nav.tsx");
    const shellNav = read("src/components/layout/issm-sidebar-nav.tsx");
    expect(sidebar).toContain("prefetch={false}");
    expect(sidebar).toContain("onPointerDown={warmRoute}");
    expect(sidebar).not.toContain("onMouseEnter={warmRoute}");
    expect(sidebar).not.toContain("onFocus={warmRoute}");
    expect(sidebar).toContain("prefetchAdmissionsHref");
    expect(mobile).toContain("prefetch={false}");
    expect(mobile).toContain("onPointerDown");
    expect(mobile).not.toContain("onMouseEnter");
    expect(mobile).not.toContain("onFocus");
    expect(mobile).toContain("prefetchAdmissionsHref");
    expect(shellNav).toContain("prefetch={false}");
    expect(shellNav).toContain('onMouseEnter={href.startsWith("/academics") ? () => scheduleNavIntent(href, active) : warmRoute}'); expect(shellNav).toContain('onFocus={href.startsWith("/academics") ? () => scheduleNavIntent(href, active) : warmRoute}');
    expect(shellNav).toContain("onPointerDown={warmRoute}");
    expect(shellNav).toContain("router.prefetch(href)");
  });

  it("does not viewport-prefetch every Admissions Admin workspace card", () => {
    const adminPage = read("src/app/(protected)/admissions/admin/page.tsx");
    expect(adminPage).toContain("ADMIN_LINKS.map");
    expect(adminPage).toContain("prefetch={false}");
  });

  it("prefetchAdmissionsHref only warms admissions paths", () => {
    const calls: string[] = [];
    prefetchAdmissionsHref((href) => calls.push(href), "/admissions/duplicates");
    prefetchAdmissionsHref((href) => calls.push(href), "/placements/dashboard");
    expect(calls).toEqual(["/admissions/duplicates"]);
  });

  it("Suspense-splits key list/detail pages including duplicates", () => {
    for (const file of [
      "src/app/(protected)/admissions/work/page.tsx",
      "src/app/(protected)/admissions/settings/page.tsx",
      "src/app/(protected)/admissions/duplicates/page.tsx",
      "src/app/(protected)/admissions/imports/page.tsx",
      "src/app/(protected)/admissions/leads/[leadId]/page.tsx",
      "src/app/(protected)/admissions/applications/[applicationId]/page.tsx",
    ]) {
      const source = read(file);
      expect(source, file).toContain("Suspense");
      expect(source, file).toContain("ShellPageChrome");
      expect(source, file).toContain("AdmissionsRoutePending");
    }
  });

  it("uses centered soft route pending without a progress bar", () => {
    const pending = read("src/components/admissions/ui/route-pending.tsx");
    expect(pending).toContain("IssmSpinner");
    expect(pending).toContain("items-center justify-center");
    expect(pending).not.toContain("issm-adm-route-pending-bar");
    for (const file of [
      "src/app/(protected)/admissions/loading.tsx",
      "src/app/(protected)/admissions/leads/loading.tsx",
      "src/app/(protected)/admissions/duplicates/loading.tsx",
      "src/app/(protected)/admissions/work/loading.tsx",
    ]) {
      const source = read(file);
      expect(source, file).toContain("AdmissionsRoutePending");
      expect(source, file).not.toContain("fullScreen");
    }
  });
});
