import { describe, expect, it } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";

describe("admissions vendor portal security contracts", () => {
  const root = process.cwd();

  it("adds vendor membership migration with RLS helpers", () => {
    const sql = readFileSync(
      join(root, "supabase/migrations/20261031130000_admissions_vendor_portal.sql"),
      "utf8",
    );
    expect(sql).toContain("admission_vendor_memberships");
    expect(sql).toContain("current_active_vendor_id");
    expect(sql).toContain("is_active_vendor_portal_user");
    expect(sql).toContain("VENDOR_PORTAL");
    expect(sql).toContain("SUSPENDED");
    expect(sql).toContain("vendor_id = public.current_active_vendor_id()");
  });

  it("keeps vendor portal modules free of Academics/Placements imports", () => {
    const files = [
      "src/server/authz/vendor-portal.ts",
      "src/server/services/admissions/vendor-portal/submit-lead.ts",
      "src/server/services/admissions/vendor-portal/list-leads.ts",
      "src/server/services/admissions/vendor-portal/dashboard.ts",
      "src/server/services/admissions/vendor-portal/reports.ts",
      "src/server/services/admissions/vendor-users.ts",
      "src/app/(vendor)/vendor/layout.tsx",
    ];
    for (const file of files) {
      const source = readFileSync(join(root, file), "utf8");
      expect(source).not.toMatch(/@\/server\/services\/(academic|placement)/);
      expect(source).not.toMatch(/\(protected\)\/(academics|placements)/);
    }
  });

  it("submits leads through intake pipeline, not direct admission_leads inserts", () => {
    const submit = readFileSync(
      join(root, "src/server/services/admissions/vendor-portal/submit-lead.ts"),
      "utf8",
    );
    expect(submit).toContain("processAdmissionLeadIntake");
    expect(submit).toContain('provider: "VENDOR_PORTAL"');
    expect(submit).toContain("vendorId: portal.vendor.id");
    expect(submit).not.toMatch(/\.from\(["']admission_leads["']\)\.insert/);
  });

  it("wires vendorId into intake receipt persistence", () => {
    const engine = readFileSync(
      join(root, "src/server/services/admissions/intake/engine.ts"),
      "utf8",
    );
    expect(engine).toContain("vendorId: payload.vendorId ?? null");
    expect(engine).toContain('provider === "VENDOR_PORTAL"');
  });
});
