import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8").replace(/\r\n/g, "\n");
}

/**
 * Placement-owned migration filenames follow the Placement module convention
 * (`placement_` / `placements_` / `phase08h_placement_` / `pdemo_placement_`).
 * Other modules (Admissions MIS, Academics attendance reports, …) must never
 * enter this set merely because their names contain "report".
 */
export function isPlacementOwnedMigration(filename: string) {
  return /(?:^|_)(?:placement|placements)(?:_|\.|$)/i.test(filename);
}

/** Filenames that would introduce Placement-owned reporting / Phase-12 analytics SQL. */
export function isPlacementReportingMigrationName(filename: string) {
  if (!isPlacementOwnedMigration(filename)) return false;
  return /report|analytics|phase.?12|dashboard.?metric/i.test(filename);
}

export function placementReportingMigrationNames(files: readonly string[]) {
  return files.filter((name) => isPlacementReportingMigrationName(name));
}

/**
 * Reporting DDL that Phase 12 must not add inside Placement-owned migrations.
 * Ordinary Placement indexes/tables (drives, offers, …) are allowed; only
 * report/analytics-named objects and any view/materialized view are forbidden.
 */
export function findPlacementReportingSqlViolations(sql: string) {
  const source = String(sql ?? "");
  const violations: string[] = [];
  if (/\bcreate\s+(or\s+replace\s+)?(temp(orary)?\s+)?(materialized\s+)?view\b/i.test(source)) {
    violations.push("VIEW");
  }
  if (/\bcreate\s+(or\s+replace\s+)?function\s+[\w."]*report[\w."]*/i.test(source)) {
    violations.push("REPORT_FUNCTION");
  }
  if (/\bcreate\s+(or\s+replace\s+)?function\s+[\w."]*analytics[\w."]*/i.test(source)) {
    violations.push("ANALYTICS_FUNCTION");
  }
  if (/\bcreate\s+table\s+(if\s+not\s+exists\s+)?[\w."]*report[\w."]*/i.test(source)) {
    violations.push("REPORT_TABLE");
  }
  if (/\bcreate\s+(unique\s+)?index\s+(if\s+not\s+exists\s+)?[\w."]*report[\w."]*/i.test(source)) {
    violations.push("REPORT_INDEX");
  }
  return violations;
}

function listPlacementOwnedMigrationFiles() {
  const migrationDir = path.resolve(process.cwd(), "supabase/migrations");
  return readdirSync(migrationDir).filter(
    (name) => name.endsWith(".sql") && isPlacementOwnedMigration(name),
  );
}

describe("placement reports Step 1 boundaries", () => {
  it("creates no Placement reporting migrations, RPCs, views, materialized views, or indexes", () => {
    const placementFiles = listPlacementOwnedMigrationFiles();
    expect(placementReportingMigrationNames(placementFiles)).toEqual([]);

    const sqlViolations = placementFiles.flatMap((name) => {
      const hits = findPlacementReportingSqlViolations(
        read(path.join("supabase/migrations", name)),
      );
      return hits.map((kind) => `${name}:${kind}`);
    });
    expect(sqlViolations).toEqual([]);

    const service = read("src/server/services/placement/reports.ts");
    expect(service).not.toContain("create or replace function");
    expect(service).not.toContain("create view");
    expect(service).not.toContain("materialized");
    expect(service).not.toContain("create index");
    const rpcCalls = [...service.matchAll(/rpc\("([^"]+)"/g)].map((match) => match[1]).sort();
    expect(rpcCalls).toEqual([
      "list_placement_final_selection_pool",
      "list_placement_final_selection_result_identifiers",
      "list_placement_joinings_for_drive",
      "list_placement_offer_identifiers",
    ]);
  });

  it("ignores Admissions and Academics reporting migrations", () => {
    const admissions = "20260926130000_admissions_mis_reporting.sql";
    const academics = "20990101000000_academics_attendance_reports.sql";
    const allMigrations = readdirSync(path.resolve(process.cwd(), "supabase/migrations"));

    expect(isPlacementOwnedMigration(admissions)).toBe(false);
    expect(isPlacementReportingMigrationName(admissions)).toBe(false);
    expect(isPlacementOwnedMigration(academics)).toBe(false);
    expect(placementReportingMigrationNames([admissions, academics])).toEqual([]);
    // Real tree: Admissions MIS reporting must exist and must not trip this suite.
    expect(allMigrations).toContain(admissions);
    expect(placementReportingMigrationNames(allMigrations)).toEqual([]);
  });

  it("fails when a Placement-owned reporting migration filename appears", () => {
    const placementViolation = "20990101000000_placement_reporting.sql";
    const placementPhase12 = "20990101000000_placements_phase12_dashboard_metrics.sql";
    const legitimatePlacement = "20260916120000_placements_drives.sql";

    expect(isPlacementOwnedMigration(legitimatePlacement)).toBe(true);
    expect(isPlacementReportingMigrationName(legitimatePlacement)).toBe(false);
    expect(placementReportingMigrationNames([legitimatePlacement])).toEqual([]);
    expect(placementReportingMigrationNames([placementViolation])).toEqual([placementViolation]);
    expect(placementReportingMigrationNames([placementPhase12])).toEqual([placementPhase12]);
  });

  it("fails when Placement-owned SQL introduces reporting RPCs, views, or indexes", () => {
    expect(
      findPlacementReportingSqlViolations(`
        create or replace function public.placement_report_summary() returns jsonb as $$ select '{}'::jsonb $$ language sql;
      `),
    ).toContain("REPORT_FUNCTION");
    expect(
      findPlacementReportingSqlViolations(`
        create materialized view public.placement_analytics_daily as select 1;
      `),
    ).toContain("VIEW");
    expect(
      findPlacementReportingSqlViolations(`
        create table public.placement_report_snapshots (id uuid primary key);
      `),
    ).toContain("REPORT_TABLE");
    expect(
      findPlacementReportingSqlViolations(`
        create index placement_report_drive_idx on public.placement_drives (id);
      `),
    ).toContain("REPORT_INDEX");
    // Legitimate Placement DDL must not be treated as reporting.
    expect(
      findPlacementReportingSqlViolations(`
        create table public.placement_drives (id uuid primary key);
        create index placement_drives_institution_idx on public.placement_drives (institution_id);
        create or replace function public.placement_drive_open(p_id uuid) returns void as $$ begin end; $$ language plpgsql;
      `),
    ).toEqual([]);
  });

  it("keeps analytics persistence and global placed flags out of reporting libs", () => {
    const aggregate = read("src/lib/placement/reports-aggregate.ts");
    const types = read("src/lib/placement/reports-types.ts");
    const query = read("src/lib/placement/reports-query.ts");
    for (const source of [aggregate, types, query]) {
      expect(source).not.toContain("is_placed");
      expect(source).not.toContain("placement_status");
      expect(source).not.toContain("placementRate");
    }
  });
});
