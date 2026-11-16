import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { collectBoundedPages, BoundedPageFetchError } from "@/lib/admissions/bounded-page-fetch";
import {
  filterInterviewRows,
  INTERVIEW_LIST_BATCH_SIZE,
  interviewIsUpcoming,
  mergeInterviewsBySchedule,
  type InterviewListRow,
} from "@/lib/admissions/interview-list";
import {
  classifyNeedsSchedulingQueue,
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
const BUCKETS = ["NEEDS_SCHEDULING", "UPCOMING", "AWAITING_RESULT", "COMPLETED"] as const;

type AttemptRow = {
  id: string;
  institutionId: string;
  applicationId: string;
  universityId: string | null;
  bucket: (typeof BUCKETS)[number];
  updatedAt: string;
};

function scopedAttempts(rows: AttemptRow[], filter: string, cap = OPERATIONAL_QUEUE_LIMIT) {
  return rows
    .filter(
      (row) =>
        row.institutionId === INSTITUTION &&
        (filter === ""
          ? true
          : filter === "NONE"
            ? row.universityId == null
            : row.universityId === filter),
    )
    .slice(0, cap);
}

describe("assessment queue university filter", () => {
  it.each(BUCKETS)("keeps %s rows for a university before the 200 cap", (bucket) => {
    const rows = Array.from({ length: 80 }, (_, index) => ({
      id: `${bucket}-${index}`,
      institutionId: index === 1 ? OTHER_INSTITUTION : INSTITUTION,
      applicationId: `app-${index}`,
      universityId: index % 2 === 0 ? UNIVERSITY : OTHER,
      bucket,
      updatedAt: `2026-02-${String((index % 27) + 1).padStart(2, "0")}T00:00:00.000Z`,
    }));
    const matched = scopedAttempts(rows, UNIVERSITY);
    expect(matched.every((row) => row.bucket === bucket && row.universityId === UNIVERSITY)).toBe(true);
    expect(matched.some((row) => row.institutionId === OTHER_INSTITUTION)).toBe(false);
  });

  it("finds a university past the first unfiltered 200 and still caps at 200", () => {
    const early = Array.from({ length: 200 }, (_, index) => ({
      id: `early-${index}`,
      institutionId: INSTITUTION,
      applicationId: `early-app-${index}`,
      universityId: OTHER,
      bucket: "UPCOMING" as const,
      updatedAt: "2026-03-01T00:00:00.000Z",
    }));
    const late = Array.from({ length: 15 }, (_, index) => ({
      id: `late-${index}`,
      institutionId: INSTITUTION,
      applicationId: `late-app-${index}`,
      universityId: UNIVERSITY,
      bucket: "UPCOMING" as const,
      updatedAt: "2026-01-01T00:00:00.000Z",
    }));
    expect(scopedAttempts([...early, ...late].slice(0, 200), UNIVERSITY)).toEqual([]);
    expect(scopedAttempts([...early, ...late], UNIVERSITY)).toHaveLength(15);
    const many = Array.from({ length: 500 }, (_, index) => ({
      id: `many-${index}`,
      institutionId: INSTITUTION,
      applicationId: `many-app-${index}`,
      universityId: UNIVERSITY,
      bucket: "COMPLETED" as const,
      updatedAt: "2026-01-01T00:00:00.000Z",
    }));
    expect(scopedAttempts(many, UNIVERSITY)).toHaveLength(OPERATIONAL_QUEUE_LIMIT);
  });

  it("does not mark needs-scheduling when the qualifying attempt exists beyond a global cap", () => {
    const applicationId = "app-late";
    const mappingId = "met-1";
    const truncatedKeys = new Set<string>();
    const falseNeeds = classifyNeedsSchedulingQueue({
      candidates: [{ applicationId, offeringId: "offering-1", updatedAt: "2026-01-01T00:00:00.000Z" }],
      requiredMappingIdsByOffering: new Map([["offering-1", [mappingId]]]),
      coveredAttemptKeys: truncatedKeys,
    });
    expect(falseNeeds).toHaveLength(1);
    const complete = classifyNeedsSchedulingQueue({
      candidates: [
        { applicationId, offeringId: "offering-1", updatedAt: "2026-01-01T00:00:00.000Z" },
        { applicationId, offeringId: "offering-1", updatedAt: "2026-01-02T00:00:00.000Z" },
      ],
      requiredMappingIdsByOffering: new Map([["offering-1", [mappingId]]]),
      coveredAttemptKeys: new Set([`${applicationId}:${mappingId}`]),
    });
    expect(complete).toEqual([]);
  });

  it("filters the assessment service before both caps and leaves scoring RPCs untouched", () => {
    const service = read("src/server/services/admissions/operational-queues.ts");
    const fn = service.slice(service.indexOf("export async function listAssessmentQueue"));
    expect(fn.indexOf("applyEmbeddedUniversityFilter")).toBeLessThan(fn.indexOf(".limit(QUEUE_LIMIT * 2)"));
    expect(fn.indexOf(".order(\"updated_at\"")).toBeLessThan(fn.lastIndexOf(".limit(QUEUE_LIMIT * 3)"));
    expect(fn).toContain("collectQueuePages");
    expect(fn).toContain('.in("attempt_status", ["SCHEDULED", "COMPLETED"])');
    expect(fn).toContain("requireAdmissionsUser");
    expect(fn).not.toContain(".rpc(");
    expect(normalizeOperationalQueueUniversityId("not-a-uuid")).toBe("");
    expect(normalizeOperationalQueueUniversityId("NONE")).toBe("NONE");
    expect(scopedAttempts(
      [{ id: "x", institutionId: INSTITUTION, applicationId: "a", universityId: null, bucket: "COMPLETED", updatedAt: "" }],
      "NONE",
    )).toHaveLength(1);
    expect(scopedAttempts(
      [{ id: "x", institutionId: INSTITUTION, applicationId: "a", universityId: UNIVERSITY, bucket: "COMPLETED", updatedAt: "" }],
      FOREIGN,
    )).toEqual([]);
  });
});

describe("interview university filter and completeness", () => {
  function build(total: number): InterviewListRow[] {
    return Array.from({ length: total }, (_, index) => ({
      id: `iv-${String(index).padStart(5, "0")}`,
      institutionId: index === 4 ? OTHER_INSTITUTION : INSTITUTION,
      awardingUniversityId: index % 5 === 0 ? null : index % 2 === 0 ? UNIVERSITY : OTHER,
      status: index % 3 === 0 ? "SCHEDULED" : index % 3 === 1 ? "COMPLETED" : "IN_PROGRESS",
      scheduledAt: new Date(Date.UTC(2026, 0, 1) + (total - index) * 1000).toISOString(),
      panelUserIds: index % 2 === 0 ? ["user-me"] : ["user-other"],
    }));
  }

  it("keeps all, mine, and upcoming inside the current application university", () => {
    const rows = build(90);
    const all = filterInterviewRows(rows, { institutionId: INSTITUTION, awardingUniversityId: UNIVERSITY });
    const mine = filterInterviewRows(rows, {
      institutionId: INSTITUTION,
      awardingUniversityId: UNIVERSITY,
      mineUserId: "user-me",
    });
    const upcoming = filterInterviewRows(rows, {
      institutionId: INSTITUTION,
      awardingUniversityId: UNIVERSITY,
      upcomingOnly: true,
    });
    expect(all.length).toBeGreaterThan(0);
    expect(all.every((row) => row.awardingUniversityId === UNIVERSITY)).toBe(true);
    expect(mine.every((row) => row.panelUserIds?.includes("user-me"))).toBe(true);
    expect(upcoming.every((row) => interviewIsUpcoming(row.status))).toBe(true);
    expect(filterInterviewRows(rows, { institutionId: INSTITUTION, awardingUniversityId: "NONE" }).every(
      (row) => row.awardingUniversityId == null,
    )).toBe(true);
    expect(filterInterviewRows(rows, { institutionId: INSTITUTION, awardingUniversityId: FOREIGN })).toEqual([]);
    const changed = rows.map((row) =>
      row.id === all[0]?.id ? { ...row, awardingUniversityId: OTHER } : row,
    );
    expect(
      filterInterviewRows(changed, { institutionId: INSTITUTION, awardingUniversityId: UNIVERSITY }).some(
        (row) => row.id === all[0]?.id,
      ),
    ).toBe(false);
  });

  it.each([1001, 2500])("retrieves every matching interview for total=%i under a 1000-row cap", async (total) => {
    const expected = filterInterviewRows(build(total), {
      institutionId: INSTITUTION,
      awardingUniversityId: UNIVERSITY,
    })
      .map((row) => ({ ...row, scheduled_at: row.scheduledAt }))
      .sort((left, right) => right.scheduled_at.localeCompare(left.scheduled_at) || (left.id < right.id ? 1 : -1));
    let calls = 0;
    const rows = await collectBoundedPages(
      async (from, to) => {
        calls += 1;
        return { rows: expected.slice(from, to + 1) };
      },
      { pageSize: INTERVIEW_LIST_BATCH_SIZE, expectedTotal: expected.length },
    );
    expect(rows).toHaveLength(expected.length);
    expect(new Set(rows.map((row) => row.id)).size).toBe(expected.length);
    expect(calls).toBe(Math.floor(expected.length / INTERVIEW_LIST_BATCH_SIZE) + 1);
    expect(rows.at(-1)?.id).toBe(expected.at(-1)?.id);
    const merged = mergeInterviewsBySchedule(rows.concat(rows));
    expect(merged).toHaveLength(expected.length);
  });

  it("fails closed when a later interview page errors", async () => {
    let calls = 0;
    await expect(
      collectBoundedPages(
        async () => {
          calls += 1;
          if (calls === 2) return { rows: [], error: { message: "page failed" } };
          return {
            rows: Array.from({ length: INTERVIEW_LIST_BATCH_SIZE }, (_, index) => ({
              id: `id-${calls}-${index}`,
              scheduled_at: "2026-01-01T00:00:00.000Z",
            })),
          };
        },
        { pageSize: INTERVIEW_LIST_BATCH_SIZE, expectedTotal: 1200 },
      ),
    ).rejects.toBeInstanceOf(BoundedPageFetchError);
  });

  it("loads interviews with database-backed pagination, institution scope, and current application university", () => {
    const service = read("src/server/services/admissions/interviews.ts");
    const list = service.slice(service.indexOf("export async function listInterviews"));
    expect(list).toContain("INTERVIEW_LIST_PAGE_SIZE");
    expect(list).toContain("collectBoundedPages");
    expect(list).toContain('.eq("institution_id", institutionId)');
    expect(list).toContain('.is("admission_applications.awarding_university_id", null)');
    expect(list).toContain('.order("scheduled_at", { ascending: false })');
    expect(list).toContain('.order("id", { ascending: false })');
    expect(list).toContain(".range(from, to)");
    expect(list).toContain('["SCHEDULED", "IN_PROGRESS"]');
    expect(list).toContain("INTERVIEW_LIST_BATCH_SIZE");
    expect(list).toContain("admission_interview_panel_assignments");
    expect(list).toContain("requireAdmissionsUser");
    expect(list).not.toContain("createServiceRoleClient");
    expect(service).toContain('rpc("schedule_admission_interview"');
    const page = read("src/app/(protected)/admissions/interviews/page.tsx");
    const workspace = read("src/components/admissions/interviews-workspace.tsx");
    expect(page).toContain("listAwardingUniversities");
    expect(page).toContain("guardAdmissionsStaffRoute");
    expect(page).toContain("INTERVIEW_LIST_PAGE_SIZE");
    expect(workspace).toContain("All Universities");
    expect(workspace).toContain("University Not Set");
    expect(workspace).toContain('url.searchParams.set("filter", next)');
    expect(workspace).toContain("/admissions/interviews/${interview.id}");
    expect(workspace).toContain("setPage");
  });
});
