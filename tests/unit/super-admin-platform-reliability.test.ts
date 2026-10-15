import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { formatInstantInTimeZone } from "@/lib/placement/institution-datetime";
import { combineOperationalStatuses } from "@/lib/super-admin/operational-campus";
import { postgrestIlikeOr } from "@/lib/super-admin/postgrest-search";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("Super Admin platform data reliability", () => {
  const data = read("src/server/services/global-admin/platform-data.ts");
  const dashboard = read("src/server/services/global-admin/dashboard.ts");
  const view = read("src/components/super-admin/dashboard-view.tsx");
  const overview = read("src/components/super-admin/platform-data-overview.tsx");
  const dataPage = read("src/app/(protected)/super-admin/data/page.tsx");

  it("formats platform timestamps in the client table instead of passing render functions", () => {
    const workspace = read("src/components/super-admin/platform-data-workspace.tsx");
    expect(workspace).toContain("TIMESTAMP_KEYS");
    expect(workspace).toContain("formatInstantInTimeZone");
    expect(workspace).not.toContain('timeStyle: "short",\n    }).format');
    for (const file of [
      "src/app/(protected)/super-admin/data/academics/page.tsx",
      "src/app/(protected)/super-admin/data/admissions/page.tsx",
      "src/app/(protected)/super-admin/data/placements/page.tsx",
    ]) {
      const page = read(file);
      expect(page).not.toContain("render:");
      expect(page).not.toContain("platformDataFormatWhen");
      expect(page).toContain("getInstitutionTimezone");
      expect(page).toContain("timeZone={timeZone}");
    }
  });

  it("formats the same instant in the institution zone on any host timezone", () => {
    const iso = "2026-10-14T11:28:00.000Z";
    const shown = formatInstantInTimeZone(iso, "Asia/Kolkata");
    const utc = new Intl.DateTimeFormat("en-IN", {
      timeZone: "UTC",
      dateStyle: "medium",
      timeStyle: "short",
      hourCycle: "h23",
    }).format(new Date(iso));
    expect(shown).toContain("16:58");
    expect(shown).not.toContain("11:28");
    expect(shown).not.toBe(utc);
    expect(formatInstantInTimeZone(iso, "Asia/Kolkata")).toBe(shown);
    expect(formatInstantInTimeZone(iso, null)).toBe(iso);
  });

  it("does not turn a failed count or list into an empty success", () => {
    expect(data).toContain('throw new AppError("INTERNAL_ERROR", "Platform data could not be loaded.")');
    expect(data).toContain('throw new AppError("INTERNAL_ERROR", "Unable to load Placement data.")');
    expect(data).not.toContain("return emptyList(safePage, safeSize);\n  }");
    expect(data).not.toContain("totalOffers: 0, acceptedOffers: 0, joinedOffers: 0");
    expect(dashboard).toContain("recentActivityError");
    expect(view).toContain("platformDataError");
    expect(view).toContain("recentActivityError");
    expect(dataPage).toContain("overview && !loadError");
  });

  it("quotes search text so filter grammar characters stay inside the pattern", () => {
    const cases = [
      ["John", "John"],
      ["person@example.com", "person@example.com"],
      ["O'Connor", "O'Connor"],
      ["Anne-Marie", "Anne-Marie"],
      ["Smith, John", "Smith, John"],
      ["Test (QA)", "Test (QA)"],
      ["100%", "100\\%"],
      ["QA_USER", "QA\\_USER"],
      ["*", "*"],
      ["a\\b", "a\\\\b"],
    ] as const;
    for (const [input, expected] of cases) {
      const filter = postgrestIlikeOr(["full_name", "email"], input);
      expect(filter).toContain(`full_name.ilike."%${expected}%"`);
      expect(filter).toContain(`email.ilike."%${expected}%"`);
      expect(filter?.match(/\.ilike\./g)?.length).toBe(2);
    }
    expect(postgrestIlikeOr(["full_name"], "   ")).toBeNull();
    expect(postgrestIlikeOr(["full_name"], "")).toBeNull();
    const long = postgrestIlikeOr(["full_name"], "x".repeat(200));
    expect(long).toContain(`"%${"x".repeat(80)}%"`);
    expect(data).toContain("postgrestIlikeOr");
    expect(data).not.toContain("ilike.%${");
  });

  it("keeps campus and institution filters beside search", () => {
    expect(data).toContain('query = query.eq("current_campus_id", campusId)');
    expect(data).toContain('query = query.eq("campus_id", campusId)');
    expect(data).toContain("applyIlikeOr");
    expect(read("src/server/services/global-admin/platform-access.ts")).toContain("postgrestIlikeOr");
  });

  it("counts campus people past the default row cap without double-counting", () => {
    const users = Array.from({ length: 1200 }, (_, index) => ({
      id: `user-${index}`,
      status: index % 2 === 0 ? "ACTIVE" : index % 5 === 0 ? "SUSPENDED" : "INACTIVE",
    }));
    const pageSize = 250;
    const pages = Array.from({ length: 5 }, (_, page) =>
      users.slice(page * pageSize, page * pageSize + pageSize),
    );
    pages[0] = [...pages[0]!, pages[0]![0]!];
    const totals = combineOperationalStatuses(pages);
    expect(totals.total).toBe(1200);
    expect(totals.active + totals.inactive).toBe(1200);
    expect(totals.active).toBe(600);
    expect(dashboard).toContain("combineOperationalStatuses");
    expect(dashboard).toContain('{ count: "exact", head: true }');
    expect(dashboard).toContain(".range(from, to)");
    expect(dashboard).not.toContain("scopedUsers.length");
  });

  it("labels campus metrics separately from institution-wide metrics", () => {
    expect(view).toContain("All campuses");
    expect(view).toContain("Campus figures follow the selector");
    expect(view).not.toContain("across modules");
    expect(overview).toContain('scope={campusScope}');
    expect(overview).toContain('scope={sharedScope}');
    expect(overview).toContain("Completed handovers");
    expect(data).toContain("student_academic_enrolments!inner(sections!inner(campus_id))");
    expect(read("src/server/services/global-admin/platform-storage.ts")).not.toContain("selectedCampusId");
    expect(data).toContain('from("programmes")');
    expect(data).toContain('from("admission_leads")');
    expect(data).toContain('from("placement_companies")');
    expect(data).toContain('from("placement_drives")');
  });
});
