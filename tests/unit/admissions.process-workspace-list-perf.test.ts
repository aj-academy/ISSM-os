import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const root = resolve(__dirname, "../..");

describe("Admissions process workspace list performance contracts", () => {
  it("discussion workspace helper batches stub scans and persisted tab pages", () => {
    const helper = readFileSync(
      resolve(root, "src/server/services/admissions/discussion-workspace-list.ts"),
      "utf8",
    );
    expect(helper).toContain("DISCUSSION_WORKSPACE_STUB_SELECT");
    expect(helper).toContain("DISCUSSION_WORKSPACE_SCAN_BATCH_SIZE");
    expect(helper).toContain("listDiscussionWorkspacePersistedPage");
    expect(helper).toContain("fetchPersistedDiscussionTabCounts");
    expect(helper).toContain('{ count: "estimated", head: true }');
    expect(helper).toContain("scanDiscussionWorkspaceQueue");
    expect(helper).toMatch(/collectBoundedPages/);
    expect(helper).toMatch(/chunkIds\(/);
  });

  it("counselling list uses DB pagination for persisted discussion tabs", () => {
    const service = readFileSync(
      resolve(root, "src/server/services/admissions/counsellor-discussions.ts"),
      "utf8",
    );
    expect(service).toContain("listDiscussionWorkspacePersistedPage");
    expect(service).toContain("scanDiscussionWorkspaceQueue");
    expect(service).toContain("COUNSELLING_DISCUSSION_PAGE_SELECT");
    expect(service).not.toContain("COUNSELLING_SCAN_CAP");
    expect(service).not.toMatch(
      /\.from\("admission_applications"\)[\s\S]*\.select\(COUNSELLING_LIST_SELECT\)[\s\S]*await request;/,
    );
  });

  it("fee discussion list uses DB pagination for persisted discussion tabs", () => {
    const service = readFileSync(
      resolve(root, "src/server/services/admissions/fee-discussions.ts"),
      "utf8",
    );
    expect(service).toContain("listDiscussionWorkspacePersistedPage");
    expect(service).toContain("FEE_DISCUSSION_PAGE_SELECT");
    expect(service).not.toMatch(/\.limit\(400\)/);
  });

  it("selected students list scans decision stubs then hydrates applications in chunks", () => {
    const service = readFileSync(
      resolve(root, "src/server/services/admissions/selection.ts"),
      "utf8",
    );
    expect(service).toContain("loadSelectedDecisionStubs");
    expect(service).toContain("SELECTED_DECISION_SCAN_SELECT");
    expect(service).toContain("hydrateSelectedApplications");
    expect(service).toContain("SELECTED_APPLICATION_HYDRATE_SELECT");
    expect(service).not.toContain("SELECTED_STUDENTS_LIST_SELECT");
  });

  it("offers and confirmations use estimated head counts", () => {
    const offers = readFileSync(
      resolve(root, "src/server/services/admissions/offers.ts"),
      "utf8",
    );
    const confirmations = readFileSync(
      resolve(root, "src/server/services/admissions/admission-confirmations.ts"),
      "utf8",
    );
    const listOffers = offers.slice(
      offers.indexOf("export async function listOffers"),
      offers.indexOf("export async function listApplicationOffers"),
    );
  expect(listOffers).toContain('{ count: "estimated", head: true }');
    expect(confirmations).toContain("listAdmissionConfirmations");
    expect(confirmations).toMatch(
      /listAdmissionConfirmations[\s\S]*count: "estimated", head: true/,
    );
  });
});