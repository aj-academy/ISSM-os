import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const root = resolve(__dirname, "../..");

describe("Applications list performance contracts", () => {
  it("avoids select(*) on the Applications list projection", () => {
    const source = readFileSync(
      resolve(root, "src/server/services/admissions/applications.ts"),
      "utf8",
    );
    const selectBlock = source.match(
      /const APPLICATION_LIST_SELECT = `([\s\S]*?)`;/,
    )?.[1];
    expect(selectBlock).toBeTruthy();
    expect(selectBlock).not.toMatch(/^\s*\*/m);
    expect(selectBlock).toContain("application_number");
    expect(selectBlock).toContain("admission_applicants");
  });

  it("defers default-path Business Journey snapshot fan-out", () => {
    const source = readFileSync(
      resolve(root, "src/server/services/admissions/applications.ts"),
      "utf8",
    );
    expect(source).toContain("enrichApplicationsJourneyAction");
    expect(source).toContain("Deferred enrichment");
    // Journey filters still enrich on the server path.
    expect(source).toContain("needsJourneyEnrich");
    expect(source).toMatch(/if \(needsJourneyEnrich\)[\s\S]*loadBusinessJourneySnapshots/);
  });

  it("chunks Business Journey PostgREST .in() populations", () => {
    const source = readFileSync(
      resolve(root, "src/server/services/admissions/business-journey-snapshots.ts"),
      "utf8",
    );
    expect(source).toContain("selectInChunks");
    expect(source).toContain("SNAPSHOT_IN_CHUNK");
    expect(source).toMatch(/selectInChunks\(ids,/);
  });

  it("does not force a full-tree refresh after Admissions topbar search", () => {
    const source = readFileSync(
      resolve(root, "src/components/layout/issm-app-shell.tsx"),
      "utf8",
    );
    const searchFn = source.match(
      /function onAdmissionsSearch\([\s\S]*?\n  \}/,
    )?.[0];
    expect(searchFn).toBeTruthy();
    expect(searchFn).toContain("router.push(href)");
    expect(searchFn).not.toContain("router.refresh()");
  });

  it("defers unused academic filter option lists off the Applications list RSC path", () => {
    const page = readFileSync(
      resolve(root, "src/app/(protected)/admissions/applications/page.tsx"),
      "utf8",
    );
    const chrome = readFileSync(
      resolve(root, "src/server/actions/admissions-applications-filter-chrome.ts"),
      "utf8",
    );
    expect(page).toContain("needsAcademicChrome");
    expect(page).toContain("deferFilterChrome");
    expect(chrome).toContain("cycles:");
    expect(chrome).toContain("intakes:");
    expect(chrome).toContain("programmes:");
  });
});
