import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const mocks = vi.hoisted(() => ({
  loadDocumentsListPage: vi.fn(),
  listActiveCampuses: vi.fn(),
  listAcademicSelectOptions: vi.fn(),
  listAcademicDocumentRequirements: vi.fn(),
  listAcademicDocumentComplianceTracker: vi.fn(),
  listAcademicDocumentVerificationQueue: vi.fn(),
  listStudentComplianceChecklist: vi.fn(),
}));

vi.mock("@/lib/env/public", () => ({ isPublicSupabaseConfigured: () => true }));
vi.mock("@/server/services/academic-documents/workspace", () => ({
  emptyDocumentsPageData: () => ({ items: [], persistence: "NOT_CONFIGURED" }),
  loadDocumentsListPage: mocks.loadDocumentsListPage,
}));
vi.mock("@/server/services/campuses/access", () => ({
  listActiveCampuses: mocks.listActiveCampuses,
}));
vi.mock("@/server/services/academic-mapping/options", () => ({
  listAcademicSelectOptions: mocks.listAcademicSelectOptions,
}));
vi.mock("@/server/services/academic-document-compliance/requirements", () => ({
  listAcademicDocumentRequirements: mocks.listAcademicDocumentRequirements,
}));
vi.mock("@/server/services/academic-document-compliance/submissions", () => ({
  listAcademicDocumentComplianceTracker: mocks.listAcademicDocumentComplianceTracker,
  listAcademicDocumentVerificationQueue: mocks.listAcademicDocumentVerificationQueue,
  listStudentComplianceChecklist: mocks.listStudentComplianceChecklist,
}));

import {
  parseComplianceQueueQuery,
  parseComplianceRequirementsQuery,
  parseComplianceTrackerQuery,
} from "@/lib/academic/document-compliance-query";
import { loadComplianceHubPage } from "@/server/services/academic-document-compliance/workspace";

const emptyOptions = {
  programmes: [],
  academicYears: [],
  batches: [],
  semesters: [],
  sections: [],
};

function hubInput(tab: "tracker" | "repository" | "requirements" | "queue") {
  return {
    session: { user: { id: "user-1" } } as never,
    role: "ACADEMIC_ADMIN" as const,
    listBasePath: "/academics/admin/documents",
    searchParams: {},
    tab,
    requirementsQuery: parseComplianceRequirementsQuery({}),
    trackerQuery: parseComplianceTrackerQuery({}),
    queueQuery: parseComplianceQueueQuery({}),
    showRequirementsTab: true,
  };
}

describe("documents navigation queries", () => {
  beforeEach(() => {
    for (const mock of Object.values(mocks)) mock.mockReset();
    mocks.listActiveCampuses.mockResolvedValue([]);
    mocks.listAcademicSelectOptions.mockResolvedValue(emptyOptions);
    mocks.listAcademicDocumentRequirements.mockResolvedValue({
      items: [],
      total: 0,
      persistence: "READY",
    });
    mocks.listAcademicDocumentComplianceTracker.mockResolvedValue({
      items: [{ id: "tracker-row-1" }],
      total: 1,
      persistence: "READY",
    });
    mocks.listAcademicDocumentVerificationQueue.mockResolvedValue({
      items: [],
      total: 0,
      persistence: "READY",
    });
    mocks.loadDocumentsListPage.mockResolvedValue({ items: [{ id: "file-1" }] });
  });

  it("skips the personal file library on the tracker home", async () => {
    const page = await loadComplianceHubPage(hubInput("tracker"));
    expect(mocks.loadDocumentsListPage).not.toHaveBeenCalled();
    expect(mocks.listAcademicDocumentComplianceTracker).toHaveBeenCalledTimes(1);
    expect(mocks.listAcademicDocumentRequirements).not.toHaveBeenCalled();
    expect(page.tracker.items).toEqual([{ id: "tracker-row-1" }]);
    expect(page.repository).toMatchObject({ items: [] });
  });

  it("loads the file library only for the repository tab", async () => {
    await loadComplianceHubPage(hubInput("repository"));
    expect(mocks.loadDocumentsListPage).toHaveBeenCalledTimes(1);
    expect(mocks.listAcademicDocumentComplianceTracker).not.toHaveBeenCalled();
  });

  it("loads campuses, academic options, and the active list in parallel", async () => {
    let inFlight = 0;
    let peak = 0;
    const track = <T,>(value: T) =>
      new Promise<T>((resolve) => {
        inFlight += 1;
        peak = Math.max(peak, inFlight);
        setTimeout(() => {
          inFlight -= 1;
          resolve(value);
        }, 40);
      });
    mocks.listActiveCampuses.mockImplementation(() => track([]));
    mocks.listAcademicSelectOptions.mockImplementation(() => track(emptyOptions));
    mocks.listAcademicDocumentComplianceTracker.mockImplementation(() =>
      track({ items: [], total: 0, persistence: "READY" as const }),
    );

    const started = Date.now();
    await loadComplianceHubPage(hubInput("tracker"));
    const elapsed = Date.now() - started;

    expect(peak).toBe(3);
    expect(elapsed).toBeLessThan(140);
  });
});

describe("academics action identity", () => {
  it("binds marks and assessment actions to the record id, not a row index", () => {
    const marksHub = readFileSync("src/components/academic-marks/marks-hub-view.tsx", "utf8");
    const marksList = readFileSync("src/components/academic-marks/marks-list-view.tsx", "utf8");
    const assessments = readFileSync(
      "src/components/academic-assessments/assessment-table-actions.tsx",
      "utf8",
    );
    expect(marksHub).toContain("data-record-id={row.id}");
    expect(marksHub).toContain("data-record-id={selected.id}");
    expect(marksHub).toContain("onClick={() => setSelected(row)}");
    expect(marksList).toContain("data-record-id={item.id}");
    expect(marksList).toContain("loadMarksWorkspaceModalAction(id)");
    expect(marksList).toContain("requests.current.isCurrent(token)");
    expect(assessments).toContain("data-record-id={item.id}");
    expect(assessments).toContain("loadAssessmentDetailModalAction(item.id)");
    expect(assessments).toContain("requests.current.isCurrent(token)");
    expect(marksHub).not.toMatch(/data-record-id=\{index\}/);
    expect(assessments).not.toMatch(/loadAssessmentDetailModalAction\(\s*index/);
  });
});
