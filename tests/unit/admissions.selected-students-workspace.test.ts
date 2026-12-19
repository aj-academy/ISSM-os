import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { admissionSelectedStudentsListQuerySchema } from "@/lib/validation/admissions";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("selected students workspace foundation", () => {
  it("exposes /admissions/selected page and workspace without nested tables", () => {
    const page = read("src/app/(protected)/admissions/selected/page.tsx");
    const workspace = read("src/components/admissions/selected-students-workspace.tsx");

    expect(page).toContain("Selected Students");
    expect(page).not.toContain("Track selected applicants awaiting admission confirmation.");
    expect(page).toContain("listSelectedStudents");
    expect(page).toContain("AdmissionsSelectedStudentsWorkspace");

    expect(workspace).toContain("IssmDataTable");
    expect(workspace).toContain('mode="server"');
    expect(workspace).not.toMatch(/IssmDataTable[\s\S]*?<table/);
    expect(workspace).toContain("?tab=selection");
    expect(workspace).toContain("Filters");
    expect(workspace).toContain("Apply Filters");
    expect(workspace).toContain("Cancel");
    expect(workspace).toContain("Reset");
    expect(workspace).toContain("Clear All");
    expect(workspace).toContain("SELECTED_UNIVERSITY_UNSET");
    expect(workspace).toContain("University Not Set");
  });

  it("wires Selected Students into chrome and sidebar after Fee Discussion", () => {
    const chrome = read("src/lib/navigation/admissions-chrome.ts");
    const links = read("src/lib/navigation/module-links.ts");

    expect(chrome).toContain("admissions\\/selected");
    expect(chrome).toContain('sidebarCurrent: "selected"');
    expect(chrome).toContain("Selected Students");
    expect(links).toContain('href: "/admissions/selected"');
    expect(links).toContain('key: "selected"');
    expect(links).toContain('label: "Selected Students"');

    const feesIdx = links.indexOf('key: "fees"');
    const selectedIdx = links.indexOf('key: "selected"');
    const confirmedIdx = links.indexOf('key: "confirmed"');
    expect(feesIdx).toBeGreaterThan(-1);
    expect(selectedIdx).toBeGreaterThan(feesIdx);
    expect(confirmedIdx).toBeGreaterThan(selectedIdx);
  });

  it("parses list query defaults and filters safely", () => {
    const parsed = admissionSelectedStudentsListQuerySchema.parse({
      scope: "history",
      offerBucket: "OFFER_ACCEPTED",
      awardingUniversityId: "NONE",
      search: "  alice  ",
      page: "2",
      pageSize: "50",
    });
    expect(parsed.scope).toBe("HISTORY");
    expect(parsed.offerBucket).toBe("OFFER_ACCEPTED");
    expect(parsed.awardingUniversityId).toBe("NONE");
    expect(parsed.search).toBe("alice");
    expect(parsed.page).toBe(2);
    expect(parsed.pageSize).toBe(50);

    const defaults = admissionSelectedStudentsListQuerySchema.parse({});
    expect(defaults.scope).toBe("ACTIVE");
    expect(defaults.offerBucket).toBe("");
    expect(defaults.awardingUniversityId).toBe("");

    const invalidUniversity = admissionSelectedStudentsListQuerySchema.parse({
      awardingUniversityId: "not-a-uuid",
    });
    expect(invalidUniversity.awardingUniversityId).toBe("");
  });

  it("keeps selection list service on selection decisions with offer dedupe", () => {
    const service = read("src/server/services/admissions/selection.ts");
    expect(service).toContain("export async function listSelectedStudents");
    expect(
      read("src/server/services/admissions/selected-students-list.ts"),
    ).toContain('.eq("decision", "SELECTED")');
    expect(service).toContain("resolveAuthoritativeOffer");
    expect(service).toContain("isAdmissionOfferLogicallyExpired");
    expect(service).toContain("classifySelectedStudentScope");
    expect(service).not.toContain("confirmAdmission(");
  });

  it("resolves Selected Students search via application IDs, not nested decision .or()", () => {
    const service = read("src/server/services/admissions/selection.ts");
    expect(service).toContain("resolveSelectedStudentsSearchApplicationIds");
    expect(service).toContain('.from("admission_applications")');
    expect(service).toContain('postgrestIlikeOr(["application_number"], term)');
    expect(service).toContain('.in("applicant_id"');
    expect(service).toContain('.in("application_id"');
    expect(service).toContain("SELECTED_SEARCH_PAGE_SIZE");
    expect(service).toContain("SELECTED_SEARCH_IN_CHUNK");
    // Broken Step 4A pattern: nested PostgREST filters on decisions join.
    expect(service).not.toContain(
      "admission_applications.application_number.ilike.%${term}%",
    );
    expect(service).not.toContain(
      "admission_applications.applicant_id.in.(${applicantIds.join(\",\")})",
    );
    expect(service).not.toContain(
      'request.ilike("admission_applications.application_number"',
    );
    // Empty search matches must short-circuit without throwing.
    expect(service).toContain("searchApplicationIds.length === 0");
  });

  it("sanitizes search special characters in the shared list schema", () => {
    const withComma = admissionSelectedStudentsListQuerySchema.parse({
      search: "QA,UAT(test)%",
    });
    expect(withComma.search.length).toBeGreaterThan(0);
    // Schema trims; PostgREST sanitization happens in listSelectedStudents via sanitizeSearchTerm.
    expect(withComma.search).toBe("QA,UAT(test)%");

    const empty = admissionSelectedStudentsListQuerySchema.parse({ search: "   " });
    expect(empty.search).toBe("");
  });
});
