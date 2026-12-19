import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { sanitizeSearchTerm } from "@/lib/search";
import { admissionSelectedStudentsListQuerySchema } from "@/lib/validation/admissions";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("selected students search correction", () => {
  it("sanitizes PostgREST-sensitive characters for search terms", () => {
    expect(sanitizeSearchTerm("  QA,UAT  ")).toBe("QA UAT");
    expect(sanitizeSearchTerm("100%")).toBe("100\\%");
    expect(sanitizeSearchTerm("foo(bar)")).toBe("foo bar ");
    expect(sanitizeSearchTerm("")).toBe("");
  });

  it("keeps list query search + filter combinations parseable", () => {
    const parsed = admissionSelectedStudentsListQuerySchema.parse({
      search: "QA WebAccept",
      scope: "HISTORY",
      offerBucket: "OFFER_ACCEPTED",
      awardingUniversityId: "c2e37464-1a77-4b57-b4b8-f4905084586b",
      programmeId: "83811d79-08e9-46f2-9a42-bab0123a977f",
      counsellorId: "492ec8d8-7058-4f35-9d5a-a78c5517bc0b",
      intakeId: "48c5e091-6517-4c96-a89b-99c4db5d35fa",
      page: "2",
      pageSize: "20",
    });
    expect(parsed.search).toBe("QA WebAccept");
    expect(parsed.scope).toBe("HISTORY");
    expect(parsed.offerBucket).toBe("OFFER_ACCEPTED");
    expect(parsed.awardingUniversityId).toBe("c2e37464-1a77-4b57-b4b8-f4905084586b");
    expect(parsed.programmeId).toBe("83811d79-08e9-46f2-9a42-bab0123a977f");
    expect(parsed.page).toBe(2);
  });

  it("implements uncapped two-stage search with empty-match short circuit", () => {
    const service = read("src/server/services/admissions/selection.ts");
    const stubs = read("src/server/services/admissions/selected-students-list.ts");

    expect(service).toMatch(/async function resolveSelectedStudentsSearchApplicationIds/);
    expect(service).toContain('postgrestIlikeOr(["application_number"], term)');
    expect(service).toContain('.in("applicant_id"');
    expect(service).toContain('.in("application_id"');
    expect(service).toContain(".range(from, from + SELECTED_SEARCH_PAGE_SIZE - 1)");
    expect(service).not.toMatch(
      /resolveSelectedStudentsSearchApplicationIds[\s\S]{0,800}\.limit\(50\)/,
    );

    // Empty candidate set returns empty rows/counts (no PostgREST exception path).
    expect(service).toContain("if (searchApplicationIds.length === 0)");
    expect(service).toContain("counts: emptyCounts");

    // Still authoritative SELECTED + institution scope (stub collector owns decision filter).
    expect(stubs).toContain('.eq("institution_id", institutionId)');
    expect(stubs).toContain('.eq("decision", "SELECTED")');
    expect(service).toContain("loadSelectedDecisionStubs");
    expect(service).toContain("classifySelectedStudentScope");
    expect(service).toContain("resolveAuthoritativeOffer");

    // No nested decision-join search predicates.
    expect(service).not.toContain("admission_applications.application_number.ilike");
    expect(service).not.toContain("admission_applications.applicant_id.in.(");
  });

  it("documents search coverage for name, application number, history, and filters", () => {
    const service = read("src/server/services/admissions/selection.ts");
    expect(service).toContain('["first_name", "middle_name", "last_name", "email", "mobile"]');
    expect(service).toContain("postgrestIlikeOr");
    expect(service).toContain("application_number");
    expect(service).toContain("query.awardingUniversityId");
    expect(service).toContain("query.programmeId");
    expect(service).toContain("query.scope");
    expect(service).toContain("query.offerBucket");
    expect(service).toContain("admissionsListOffset");
  });
});
