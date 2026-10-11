import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { collectBoundedPages } from "@/lib/admissions/bounded-page-fetch";
import {
  applicationMatchesOperationalQueueUniversity,
  classifyMissingRequiredQueue,
  normalizeOperationalQueueUniversityId,
  OPERATIONAL_QUEUE_LIMIT,
} from "@/lib/admissions/operational-queue";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const UNIVERSITY = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const FOREIGN = "33333333-3333-4333-8333-333333333333";
const INSTITUTION = "inst-a";
const OTHER_INSTITUTION = "inst-b";

const DOCUMENT_BUCKETS = ["AWAITING_REVIEW", "REJECTED", "MISSING_REQUIRED"] as const;
const ELIGIBILITY_BUCKETS = ["PENDING", "IN_REVIEW", "INFORMATION_REQUIRED"] as const;

type QueueRow = {
  id: string;
  institutionId: string;
  universityId: string | null;
  bucket: string;
};

function buildRows(total: number, bucket: string): QueueRow[] {
  return Array.from({ length: total }, (_, index) => ({
    id: `id-${String(index).padStart(5, "0")}`,
    institutionId: index === 3 ? OTHER_INSTITUTION : INSTITUTION,
    universityId: index % 5 === 0 ? null : index % 2 === 0 ? UNIVERSITY : OTHER,
    bucket,
  }));
}

function scopedQueue(rows: QueueRow[], filter: string, cap = OPERATIONAL_QUEUE_LIMIT) {
  return rows
    .filter(
      (row) =>
        row.institutionId === INSTITUTION &&
        applicationMatchesOperationalQueueUniversity(row.universityId, filter),
    )
    .slice(0, cap);
}

describe("operational queue university filter", () => {
  it("normalizes NONE, UUIDs, blank, and malformed values", () => {
    expect(normalizeOperationalQueueUniversityId(" NONE ")).toBe("NONE");
    expect(normalizeOperationalQueueUniversityId(` ${UNIVERSITY} `)).toBe(UNIVERSITY);
    expect(normalizeOperationalQueueUniversityId(FOREIGN)).toBe(FOREIGN);
    expect(normalizeOperationalQueueUniversityId("")).toBe("");
    expect(normalizeOperationalQueueUniversityId("not-a-uuid")).toBe("");
    expect(normalizeOperationalQueueUniversityId(undefined)).toBe("");
  });

  it.each(DOCUMENT_BUCKETS)("keeps document bucket %s inside the university and institution", (bucket) => {
    const rows = buildRows(80, bucket);
    const matched = scopedQueue(rows, UNIVERSITY);
    expect(matched.length).toBeGreaterThan(0);
    expect(matched.every((row) => row.bucket === bucket)).toBe(true);
    expect(matched.every((row) => row.universityId === UNIVERSITY)).toBe(true);
    expect(matched.every((row) => row.institutionId === INSTITUTION)).toBe(true);
  });

  it.each(ELIGIBILITY_BUCKETS)(
    "keeps eligibility bucket %s inside the university and institution",
    (bucket) => {
      const rows = buildRows(80, bucket);
      const matched = scopedQueue(rows, UNIVERSITY);
      expect(matched.length).toBeGreaterThan(0);
      expect(matched.every((row) => row.bucket === bucket)).toBe(true);
      expect(matched.every((row) => row.universityId === UNIVERSITY)).toBe(true);
    },
  );

  it("returns only unset universities for NONE and no rows for an unknown or foreign id", () => {
    const rows = buildRows(40, "PENDING");
    const unset = scopedQueue(rows, "NONE");
    expect(unset.length).toBeGreaterThan(0);
    expect(unset.every((row) => row.universityId == null)).toBe(true);
    expect(scopedQueue(rows, FOREIGN)).toEqual([]);
    const foreignInstitution = rows.filter(
      (row) =>
        row.institutionId === OTHER_INSTITUTION &&
        applicationMatchesOperationalQueueUniversity(row.universityId, UNIVERSITY),
    );
    expect(scopedQueue(rows, UNIVERSITY).some((row) => foreignInstitution.some((item) => item.id === row.id))).toBe(
      false,
    );
  });

  it("finds a university match past the first unfiltered 200 and still caps at 200", () => {
    const early = Array.from({ length: 200 }, (_, index) => ({
      id: `early-${index}`,
      institutionId: INSTITUTION,
      universityId: OTHER,
      bucket: "AWAITING_REVIEW",
    }));
    const late = Array.from({ length: 30 }, (_, index) => ({
      id: `late-${index}`,
      institutionId: INSTITUTION,
      universityId: UNIVERSITY,
      bucket: "AWAITING_REVIEW",
    }));
    const rows = [...early, ...late];
    const cappedThenFiltered = rows
      .slice(0, OPERATIONAL_QUEUE_LIMIT)
      .filter((row) => applicationMatchesOperationalQueueUniversity(row.universityId, UNIVERSITY));
    expect(cappedThenFiltered).toEqual([]);
    const filteredThenCapped = scopedQueue(rows, UNIVERSITY);
    expect(filteredThenCapped).toHaveLength(30);
    expect(filteredThenCapped[0]?.id).toBe("late-0");

    const many = buildRows(500, "PENDING").map((row) => ({ ...row, universityId: UNIVERSITY, institutionId: INSTITUTION }));
    expect(scopedQueue(many, UNIVERSITY)).toHaveLength(OPERATIONAL_QUEUE_LIMIT);
    expect(new Set(scopedQueue(many, UNIVERSITY).map((row) => row.id)).size).toBe(OPERATIONAL_QUEUE_LIMIT);
  });

  it("does not mark a document missing when the current row exists beyond a global 1000-row cap", async () => {
    const applicationId = "app-late";
    const documents = [
      ...Array.from({ length: 1000 }, (_, index) => ({
        id: `doc-${index}`,
        application_id: `other-${index}`,
        document_type_id: "passport",
      })),
      { id: "doc-late", application_id: applicationId, document_type_id: "passport" },
    ];
    const truncated = documents.slice(0, 1000);
    const falseMissing = classifyMissingRequiredQueue({
      candidates: [{ applicationId, offeringId: "offering-1", updatedAt: "2026-01-01T00:00:00.000Z" }],
      requiredTypeIdsByOffering: new Map([["offering-1", ["passport"]]]),
      currentTypeIdsByApplication: new Map(
        [[applicationId, new Set(truncated.filter((row) => row.application_id === applicationId).map((row) => row.document_type_id))]],
      ),
    });
    expect(falseMissing).toHaveLength(1);

    const scoped = await collectBoundedPages(
      async (from, to) => ({
        rows: documents
          .filter((row) => row.application_id === applicationId)
          .slice(from, to + 1),
      }),
      { pageSize: 500, expectedTotal: 1 },
    );
    const complete = classifyMissingRequiredQueue({
      candidates: [
        { applicationId, offeringId: "offering-1", updatedAt: "2026-01-01T00:00:00.000Z" },
        { applicationId, offeringId: "offering-1", updatedAt: "2026-01-02T00:00:00.000Z" },
      ],
      requiredTypeIdsByOffering: new Map([["offering-1", ["passport"]]]),
      currentTypeIdsByApplication: new Map([
        [applicationId, new Set(scoped.map((row) => row.document_type_id))],
      ]),
    });
    expect(complete).toEqual([]);
  });

  it("classifies a genuinely missing required document once and preserves the queue cap", () => {
    const candidates = Array.from({ length: 250 }, (_, index) => ({
      applicationId: `app-${index}`,
      offeringId: "offering-1",
      updatedAt: `2026-01-${String((index % 28) + 1).padStart(2, "0")}T00:00:00.000Z`,
    }));
    const present = new Map<string, Set<string>>([["app-0", new Set(["passport"])]]);
    const missing = classifyMissingRequiredQueue({
      candidates,
      requiredTypeIdsByOffering: new Map([["offering-1", ["passport"]]]),
      currentTypeIdsByApplication: present,
    });
    expect(missing).toHaveLength(OPERATIONAL_QUEUE_LIMIT);
    expect(missing.some((row) => row.applicationId === "app-0")).toBe(false);
    expect(new Set(missing.map((row) => row.applicationId)).size).toBe(OPERATIONAL_QUEUE_LIMIT);
  });
});

describe("operational queue university source contracts", () => {
  const service = read("src/server/services/admissions/operational-queues.ts");
  const documentsPage = read("src/app/(protected)/admissions/queues/documents/page.tsx");
  const eligibilityPage = read("src/app/(protected)/admissions/queues/eligibility/page.tsx");
  const assessmentsPage = read("src/app/(protected)/admissions/queues/assessments/page.tsx");
  const workspace = read("src/components/admissions/operational-queue-workspace.tsx");
  const documentsFn = service.slice(
    service.indexOf("export async function listDocumentQueue"),
    service.indexOf("export async function listEligibilityQueue"),
  );
  const eligibilityFn = service.slice(
    service.indexOf("export async function listEligibilityQueue"),
    service.indexOf("export async function listAssessmentQueue"),
  );
  const assessmentFn = service.slice(service.indexOf("export async function listAssessmentQueue"));

  it("filters university before each queue limit and loads current documents completely", () => {
    expect(documentsFn.indexOf("applyEmbeddedUniversityFilter")).toBeLessThan(
      documentsFn.indexOf(".limit(QUEUE_LIMIT * 3)"),
    );
    expect(documentsFn.indexOf("applyApplicationUniversityFilter")).toBeLessThan(
      documentsFn.indexOf(".limit(QUEUE_LIMIT * 2)"),
    );
    expect(eligibilityFn.indexOf("applyEmbeddedUniversityFilter")).toBeLessThan(
      eligibilityFn.indexOf(".limit(QUEUE_LIMIT)"),
    );
    expect(documentsFn).toContain('.eq("institution_id", institutionId)');
    expect(service).toContain('.is("admission_applications.awarding_university_id", null)');
    expect(service).toContain('.is("awarding_university_id", null)');
    expect(documentsFn).toContain("collectQueuePages");
    expect(service).toContain("collectBoundedPages");
    expect(documentsFn).toContain('.in("application_id", ids)');
    expect(documentsFn).toContain("is_current");
    expect(eligibilityFn).toContain('.eq("institution_id", institutionId)');
    expect(eligibilityFn).toContain("PENDING_INFORMATION");
    expect(assessmentFn).toContain("applyEmbeddedUniversityFilter");
    expect(assessmentFn.indexOf("applyEmbeddedUniversityFilter")).toBeLessThan(
      assessmentFn.indexOf(".limit(QUEUE_LIMIT * 2)"),
    );
    expect(assessmentFn.indexOf("applyEmbeddedUniversityFilter")).toBeLessThan(
      assessmentFn.lastIndexOf(".limit(QUEUE_LIMIT * 3)"),
    );
    expect(service).toContain("requireAdmissionsUser");
    expect(service).not.toContain("createServiceRoleClient");
    expect(service).not.toContain(".insert(");
    expect(service).not.toContain(".update(");
    expect(service).not.toContain(".delete(");
    expect(service).not.toContain(".rpc(");
  });

  it("keeps the selector on documents and eligibility and preserves queue URL state", () => {
    expect(documentsPage).toContain("listAwardingUniversities");
    expect(documentsPage).toContain("awardingUniversityId");
    expect(documentsPage).toContain("guardAdmissionsStaffRoute");
    expect(eligibilityPage).toContain("listAwardingUniversities");
    expect(eligibilityPage).toContain("awardingUniversityId");
    expect(eligibilityPage).toContain("guardAdmissionsStaffRoute");
    expect(assessmentsPage).toContain("awardingUniversityId");
    expect(assessmentsPage).toContain("listAwardingUniversities");
    expect(workspace).toContain("All Universities");
    expect(workspace).toContain("University Not Set");
    expect(workspace).toContain("url.searchParams.set(queueParam, next)");
    expect(workspace).toContain('url.searchParams.set("awardingUniversityId", value)');
  });
});
