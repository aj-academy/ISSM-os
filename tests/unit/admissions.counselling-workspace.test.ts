import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("admissions counselling workspace wiring", () => {
  it("adds a Counselling sidebar link under Admissions Process", () => {
    const links = read("src/lib/navigation/module-links.ts");
    expect(links).toContain('href: "/admissions/counselling"');
    expect(links).toContain('label: "Counselling"');
    expect(links).toContain('key: "counselling"');
    expect(links).toContain('group: "Admissions Process"');
  });

  it("registers counselling chrome for active-route highlighting", () => {
    const chrome = read("src/lib/navigation/admissions-chrome.ts");
    expect(chrome).toContain("admissions\\/counselling");
    expect(chrome).toContain('sidebarCurrent: "counselling"');
    expect(chrome).toContain('pageTitle: "Counselling"');
  });

  it("deep-links Open to the existing counselling application tab", () => {
    const workspace = read("src/components/admissions/counselling-workspace.tsx");
    expect(workspace).toContain("?tab=counselling");
    expect(workspace).toContain("/admissions/applications/");
    expect(workspace).toContain("Apply Filters");
    expect(workspace).toContain("All Universities");
    expect(workspace).toContain("University Not Set");
    expect(workspace).toContain("IssmDataTable");
    expect(workspace).toContain('mode="server"');
    expect(workspace).not.toMatch(/<table[\s>]/);
  });

  it("reuses the list service and does not invent discussion tables", () => {
    const page = read("src/app/(protected)/admissions/counselling/page.tsx");
    const service = read("src/server/services/admissions/counsellor-discussions.ts");
    expect(page).toContain("listCounsellorDiscussions");
    expect(service).toContain("export async function listCounsellorDiscussions");
    expect(service).toContain("classifyCounsellingQueueStatus");
    expect(service).toContain("loadBusinessJourneySnapshots");
    expect(service).toContain("listDiscussionWorkspacePersistedPage");
    expect(service).toContain("Does not create tables/RPCs");
    expect(service).not.toMatch(/create table public\./i);
  });

  it("keeps Filters behind a modal with apply/cancel/reset", () => {
    const workspace = read("src/components/admissions/counselling-workspace.tsx");
    expect(workspace).toContain("AdmissionsModal");
    expect(workspace).toContain("applyFilters");
    expect(workspace).toContain("closeFilters");
    expect(workspace).toContain("resetFilters");
    expect(workspace).toContain("filtersOpen");
  });
});

describe("admissions counselling list query schema", () => {
  it("parses university NONE and default AWAITING status", async () => {
    const { admissionCounsellorDiscussionListQuerySchema } = await import(
      "@/lib/validation/admissions"
    );
    const parsed = admissionCounsellorDiscussionListQuerySchema.parse({
      awardingUniversityId: "NONE",
      status: "awaiting",
      search: "  Ada  ",
    });
    expect(parsed.awardingUniversityId).toBe("NONE");
    expect(parsed.status).toBe("AWAITING");
    expect(parsed.search).toBe("Ada");
  });

  it("rejects inventing FOLLOW_UP as a queue status", async () => {
    const { admissionCounsellorDiscussionListQuerySchema } = await import(
      "@/lib/validation/admissions"
    );
    const parsed = admissionCounsellorDiscussionListQuerySchema.parse({
      status: "FOLLOW_UP",
    });
    expect(parsed.status).toBe("AWAITING");
  });
});
