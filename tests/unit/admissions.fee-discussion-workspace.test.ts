import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("admissions fee discussion workspace wiring", () => {
  it("adds a Fee Discussion sidebar link immediately after Counselling", () => {
    const links = read("src/lib/navigation/module-links.ts");
    expect(links).toContain('href: "/admissions/fees"');
    expect(links).toContain('label: "Fee Discussion"');
    expect(links).toContain('key: "fees"');
    expect(links).toContain('group: "Admissions Process"');
    const counsellingPos = links.indexOf('key: "counselling"');
    const feesPos = links.indexOf('key: "fees"');
    expect(counsellingPos).toBeGreaterThan(-1);
    expect(feesPos).toBeGreaterThan(counsellingPos);
  });

  it("registers fee discussion chrome for active-route highlighting", () => {
    const chrome = read("src/lib/navigation/admissions-chrome.ts");
    expect(chrome).toContain("admissions\\/fees");
    expect(chrome).toContain('sidebarCurrent: "fees"');
    expect(chrome).toContain('pageTitle: "Fee Discussion"');
  });

  it("deep-links Open to the existing fees application tab", () => {
    const workspace = read("src/components/admissions/fee-discussion-workspace.tsx");
    expect(workspace).toContain("?tab=fees");
    expect(workspace).toContain("/admissions/applications/");
    expect(workspace).toContain("Apply Filters");
    expect(workspace).toContain("All Universities");
    expect(workspace).toContain("University Not Set");
    expect(workspace).toContain("IssmDataTable");
    expect(workspace).toContain('mode="server"');
    expect(workspace).not.toMatch(/<table[\s>]/);
  });

  it("reuses the list service and does not invent discussion tables or expose amounts", () => {
    const page = read("src/app/(protected)/admissions/fees/page.tsx");
    const service = read("src/server/services/admissions/fee-discussions.ts");
    expect(page).toContain("listFeeDiscussions");
    expect(service).toContain("export async function listFeeDiscussions");
    expect(service).toContain("classifyFeeDiscussionQueueStatus");
    expect(service).toContain("loadBusinessJourneySnapshots");
    expect(service).toContain("listDiscussionWorkspacePersistedPage");
    expect(service).toContain("Does not create tables/RPCs");
    expect(service).not.toMatch(/create table public\./i);
    // List batch select must not pull sensitive financial note/amount columns.
    const listHelper = read("src/server/services/admissions/discussion-workspace-list.ts");
    expect(listHelper).toContain("scheduled_at");
    const listBatch = service.slice(
      service.indexOf("export async function listFeeDiscussions"),
      service.indexOf("export async function getApplicationFeePanel"),
    );
    expect(listBatch).not.toContain("proposed_amount");
    expect(listBatch).not.toContain("agreed_amount");
    expect(listBatch).not.toContain("scholarship_notes");
    expect(listBatch).not.toContain("payment_plan_notes");
    expect(listBatch).not.toContain("remarks");
  });

  it("keeps Filters behind a modal with apply/cancel/reset", () => {
    const workspace = read("src/components/admissions/fee-discussion-workspace.tsx");
    expect(workspace).toContain("AdmissionsModal");
    expect(workspace).toContain("applyFilters");
    expect(workspace).toContain("closeFilters");
    expect(workspace).toContain("resetFilters");
    expect(workspace).toContain("filtersOpen");
  });
});

describe("admissions fee discussion list query schema", () => {
  it("parses university NONE and default AWAITING status", async () => {
    const { admissionFeeDiscussionListQuerySchema } = await import(
      "@/lib/validation/admissions"
    );
    const parsed = admissionFeeDiscussionListQuerySchema.parse({
      awardingUniversityId: "NONE",
      status: "awaiting",
      search: "  Ada  ",
    });
    expect(parsed.awardingUniversityId).toBe("NONE");
    expect(parsed.status).toBe("AWAITING");
    expect(parsed.search).toBe("Ada");
  });

  it("rejects inventing PAYMENT_PENDING as a queue status", async () => {
    const { admissionFeeDiscussionListQuerySchema } = await import(
      "@/lib/validation/admissions"
    );
    const parsed = admissionFeeDiscussionListQuerySchema.parse({
      status: "PAYMENT_PENDING",
    });
    expect(parsed.status).toBe("AWAITING");
  });
});
