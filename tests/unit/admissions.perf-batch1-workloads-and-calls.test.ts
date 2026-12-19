import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearWorkloadCountCacheForTests,
  countActiveAssignedLeadsByUsers,
} from "@/server/services/admissions/workload-counts";

const ROOT = path.resolve(__dirname, "../..");
function read(rel: string) {
  return readFileSync(path.join(ROOT, rel), "utf8");
}

vi.mock("server-only", () => ({}));
vi.mock("@/server/db/service-role-client", () => ({
  isServiceRoleConfigured: () => false,
}));

describe("Batch 1: Indexed workload counts & Call Activity performance", () => {
  beforeEach(() => {
    clearWorkloadCountCacheForTests();
  });

  it("counts active assigned leads with head-only exact count queries and actor-scoped cache", async () => {
    const selectMock = vi.fn();
    const fallbackClient = {
      from: (table: string) => {
        expect(table).toBe("admission_leads");
        return {
          select: (cols: string, opts: { count?: string; head?: boolean }) => {
            selectMock(cols, opts);
            return {
              eq: () => ({
                eq: (_col: string, userId: string) => ({
                  is: () => ({
                    in: async () => ({
                      count: userId === "u1" ? 1420 : 380,
                      error: null,
                    }),
                  }),
                }),
              }),
            };
          },
        };
      },
    };

    const first = await countActiveAssignedLeadsByUsers({
      institutionId: "inst-1",
      actorUserId: "admin-1",
      userIds: ["u1", "u2"],
      fallbackClient,
    });
    expect(first.get("u1")).toBe(1420);
    expect(first.get("u2")).toBe(380);
    expect(selectMock).toHaveBeenCalledTimes(2);
    expect(selectMock).toHaveBeenCalledWith("id", { count: "exact", head: true });

    // Second call for same actor hits cache (0 DB queries)
    const cached = await countActiveAssignedLeadsByUsers({
      institutionId: "inst-1",
      actorUserId: "admin-1",
      userIds: ["u1", "u2"],
      fallbackClient,
    });
    expect(cached.get("u1")).toBe(1420);
    expect(selectMock).toHaveBeenCalledTimes(2);

    // Different actor does NOT share cache entry
    await countActiveAssignedLeadsByUsers({
      institutionId: "inst-1",
      actorUserId: "admin-2",
      userIds: ["u1"],
      fallbackClient,
    });
    expect(selectMock).toHaveBeenCalledTimes(3);
  });

  it("eliminates full-table workload scans in memberships, leads, and assignment core", () => {
    const memberships = read("src/server/services/admissions/memberships.ts");
    const leads = read("src/server/services/admissions/leads.ts");
    const assignmentCore = read("src/server/services/admissions/lead-assignment-core.ts");

    expect(memberships).toContain("countActiveAssignedLeadsByUsers");
    expect(memberships).not.toContain('.select("assigned_to_user_id")');
    expect(leads).toContain("countActiveAssignedLeadsByUsers");
    expect(leads).not.toContain('.select("assigned_to_user_id")');
    expect(assignmentCore).toContain('{ count: "exact", head: true }');
    expect(assignmentCore).not.toContain('.select("assigned_to_user_id")');
  });

  it("optimizes Call Activity with flat indexed page queries, summary caching, and 57014 handling", () => {
    const calls = read("src/server/services/admissions/lead-calls.ts");
    expect(calls).toContain("CALLS_SUMMARY_CACHE_TTL_MS");
    expect(calls).toContain("loadServiceLeadReadAccess");
    expect(calls).toContain("needsLeadJoin");
    expect(calls).toContain('code === "57014"');
    expect(calls).not.toContain(".limit(5000)");
  });
});
