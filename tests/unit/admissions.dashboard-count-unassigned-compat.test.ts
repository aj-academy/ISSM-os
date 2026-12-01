import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Coordination contract: PR #381 ships count_admission_leads_created_in_range for
 * dashboard performance. PR #388 must overlay Admin-only unassigned visibility on
 * that same function after #381 merges, without dropping the #381 allowlist entry.
 */
describe("PR #381 dashboard count × PR #388 unassigned visibility compatibility", () => {
  const root = process.cwd();
  const allowlist = readFileSync(
    path.join(root, "scripts/production-migration-allowlist.txt"),
    "utf8",
  );
  const perfRpc = readFileSync(
    path.join(root, "supabase/migrations/20261201043000_dashboard_lead_count_in_range_rpc.sql"),
    "utf8",
  ).replace(/\r\n/g, "\n");
  const visibilityOverlay = readFileSync(
    path.join(
      root,
      "supabase/migrations/20261201120000_admissions_unassigned_visibility_admin_only.sql",
    ),
    "utf8",
  ).replace(/\r\n/g, "\n");

  it("preserves both Production allowlist entries in dependency order", () => {
    expect(allowlist).toContain("20261201043000_dashboard_lead_count_in_range_rpc.sql");
    expect(allowlist).toContain("20261201120000_admissions_unassigned_visibility_admin_only.sql");
    expect(allowlist).toContain("20261201121000_admissions_bulk_lead_import_setbased.sql");
    const perfIdx = allowlist.indexOf("20261201043000_dashboard_lead_count_in_range_rpc.sql");
    const visIdx = allowlist.indexOf(
      "20261201120000_admissions_unassigned_visibility_admin_only.sql",
    );
    expect(perfIdx).toBeGreaterThanOrEqual(0);
    expect(visIdx).toBeGreaterThan(perfIdx);
  });

  it("keeps #381 SECURITY DEFINER performance shape while #388 excludes unassigned for non-admins", () => {
    expect(perfRpc).toContain("count_admission_leads_created_in_range");
    expect(perfRpc).toContain("SECURITY DEFINER");
    expect(perfRpc).toContain("is_admissions_lead_ops_manager()");

    expect(visibilityOverlay).toContain("CREATE OR REPLACE FUNCTION public.count_admission_leads_created_in_range");
    expect(visibilityOverlay).toContain("is_admissions_unassigned_lead_viewer()");
    expect(visibilityOverlay).toContain("v_can_view_unassigned");
    expect(visibilityOverlay).toContain("OR l.assigned_to_user_id IS NOT NULL");
  });
});
