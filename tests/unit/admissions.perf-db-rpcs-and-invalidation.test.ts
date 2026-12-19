import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearWorkloadCountCacheForTests,
  countActiveAssignedLeadsByUsers,
  invalidateWorkloadCountsForInstitution,
} from "@/server/services/admissions/workload-counts";

const ROOT = path.resolve(__dirname, "../..");
function read(rel: string) {
  return readFileSync(path.join(ROOT, rel), "utf8");
}

vi.mock("server-only", () => ({}));
vi.mock("@/server/db/service-role-client", () => ({
  isServiceRoleConfigured: () => false,
}));

describe("Next-stage DB performance migration, RPC wiring, and cache invalidation", () => {
  beforeEach(() => {
    clearWorkloadCountCacheForTests();
  });

  it("invalidates workload cache per institution without affecting other institutions", async () => {
    let calls = 0;
    const client = {
      from: () => ({
        select: () => ({
          eq: () => ({
            eq: () => ({
              is: () => ({
                in: async () => {
                  calls += 1;
                  return { count: calls * 10, error: null };
                },
              }),
            }),
          }),
        }),
      }),
    };

    const a1 = await countActiveAssignedLeadsByUsers({
      institutionId: "inst-a",
      actorUserId: "u-admin",
      userIds: ["c1"],
      fallbackClient: client,
    });
    const b1 = await countActiveAssignedLeadsByUsers({
      institutionId: "inst-b",
      actorUserId: "u-admin",
      userIds: ["c1"],
      fallbackClient: client,
    });
    expect(a1.get("c1")).toBe(10);
    expect(b1.get("c1")).toBe(20);

    invalidateWorkloadCountsForInstitution("inst-a");

    const a2 = await countActiveAssignedLeadsByUsers({
      institutionId: "inst-a",
      actorUserId: "u-admin",
      userIds: ["c1"],
      fallbackClient: client,
    });
    const b2 = await countActiveAssignedLeadsByUsers({
      institutionId: "inst-b",
      actorUserId: "u-admin",
      userIds: ["c1"],
      fallbackClient: client,
    });
    expect(a2.get("c1")).toBe(30); // invalidated & refreshed
    expect(b2.get("c1")).toBe(20); // untouched
  });

  it("defines CONCURRENTLY indexes and service_role-only SECURITY DEFINER RPCs with fixed search_path", () => {
    const sql = read(
      "supabase/migrations/20261216141500_admissions_perf_indexes_and_agg_rpcs.sql",
    );
    const rollback = read("docs/performance/ROLLBACK_20261216141500_admissions_perf.sql");

    expect(sql).toContain("CREATE INDEX CONCURRENTLY IF NOT EXISTS admission_lead_assignment_events_inst_owner_perf_idx");
    expect(sql).toContain("CREATE INDEX CONCURRENTLY IF NOT EXISTS admission_lead_calls_inst_staff_called_idx");
    expect(sql).toContain("CREATE INDEX CONCURRENTLY IF NOT EXISTS admission_lead_source_attributions_inst_last_seen_idx");
    expect(sql).toContain("CREATE INDEX CONCURRENTLY IF NOT EXISTS admission_leads_active_prog_created_idx");

    for (const fn of [
      "admissions_staff_workload_counts_agg",
      "admissions_calls_summary_agg",
      "admissions_report_counsellor_agg",
      "admissions_report_source_agg",
      "admissions_report_programme_agg",
    ]) {
      expect(sql).toContain(`CREATE OR REPLACE FUNCTION public.${fn}`);
      expect(sql).toContain(`REVOKE ALL ON FUNCTION public.${fn}`);
      expect(sql).toContain(`GRANT EXECUTE ON FUNCTION public.${fn}`);
      expect(rollback).toContain(`DROP FUNCTION IF EXISTS public.${fn}`);
    }
    expect(sql).toContain("SET search_path = pg_catalog, public");
    expect(sql).not.toMatch(/GRANT EXECUTE ON FUNCTION[\s\S]{0,120}TO authenticated/i);
    // Verify ChatGPT review fixes: EXISTS semi-joins (no row multiplication), scoped_leads joins, and dual scope checks
    expect(sql).toContain("JOIN scoped_leads sl ON sl.id = c.lead_id");
    expect(sql).toContain("JOIN scoped_leads sl ON sl.id = f.lead_id");
    expect(sql).toContain("JOIN scoped_leads sl ON sl.id = a.lead_id");
    expect(sql).toContain("JOIN scoped_leads sl ON sl.id = d.existing_lead_id");
    expect(sql).toContain("AND EXISTS (");
    expect(sql).toContain("AND l.scope_id = ANY");
    expect(sql).toContain("p_assigned_to_user_id IS NULL OR c.staff_user_id = p_assigned_to_user_id");
    expect(sql).toContain("outcome IN ('CONNECTED', 'INTERESTED')");
    expect(sql).toContain("outcome IN ('CALLBACK_REQUESTED', 'FOLLOW_UP_REQUIRED')");
    expect(sql).toContain("count(DISTINCT l.converted_application_id)");
    expect(sql).toContain("count(DISTINCT cl.converted_application_id)");
  });

  it("wires all 5 RPCs, fixes last_seen_at, and invalidates caches on lead/assignment/call mutations", () => {
    const reporting = read("src/server/services/admissions/reporting/index.ts");
    const calls = read("src/server/services/admissions/lead-calls.ts");
    const workloads = read("src/server/services/admissions/workload-counts.ts");
    const leadActions = read("src/server/actions/admissions-leads.ts");
    const assignActions = read("src/server/actions/admissions-lead-assignment.ts");
    const crmActions = read("src/server/actions/admissions-crm.ts");
    const assignCore = read("src/server/services/admissions/lead-assignment-core.ts");

    expect(workloads).toContain("admissions_staff_workload_counts_agg");
    expect(calls).toContain("admissions_calls_summary_agg");
    expect(calls).toContain("invalidateCallsSummaryForInstitution");
    expect(reporting).toContain("admissions_report_counsellor_agg");
    expect(reporting).toContain("admissions_report_source_agg");
    expect(reporting).toContain("admissions_report_programme_agg");
    expect(reporting).toContain("last_seen_at");
    expect(reporting).not.toContain('.gte("seen_at"');

    expect(leadActions).toContain("invalidateWorkloadCountsForInstitution");
    expect(assignActions).toContain("invalidateWorkloadCountsForInstitution");
    expect(crmActions).toContain("invalidateWorkloadCountsForInstitution");
    // Automatic load-balanced assignment never reads cached workload counts.
    expect(assignCore).not.toContain("workloadCountCache");
  });
});
