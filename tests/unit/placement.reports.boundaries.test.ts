import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

/** Placement migration filenames use `placement` / `placements` (P1–P11 convention). */
const PLACEMENT_MIGRATION_NAME = /placement/i;

/** Reporting objects Phase 12 must not add under Placement-owned migrations. */
const PLACEMENT_REPORTING_OBJECT_NAME = /report|analytics|phase.?12|dashboard.?metric/i;

/**
 * Placement Phase 12 boundary: reporting/analytics migrations are forbidden
 * only for Placement-owned files. Other modules may ship their own reporting SQL.
 */
function placementReportingMigrationNames(files: readonly string[]) {
  return files.filter(
    (name) => PLACEMENT_MIGRATION_NAME.test(name) && PLACEMENT_REPORTING_OBJECT_NAME.test(name),
  );
}

describe("placement reports Step 1 boundaries", () => {
  it("creates no Placement reporting migrations, RPCs, views, materialized views, or indexes", () => {
    const migrationDir = path.resolve(process.cwd(), "supabase/migrations");
    const files = readdirSync(migrationDir);
    expect(placementReportingMigrationNames(files)).toEqual([]);

    const service = read("src/server/services/placement/reports.ts");
    expect(service).not.toContain("create or replace function");
    expect(service).not.toContain("create view");
    expect(service).not.toContain("materialized");
    expect(service).not.toContain("create index");
    expect(service).not.toContain('rpc("');
  });

  it("ignores other modules' reporting migrations and still flags Placement ones", () => {
    const admissions = "20260926130000_admissions_mis_reporting.sql";
    const academics = "20990101000000_academics_attendance_reports.sql";
    const placementViolation = "20990101000000_placement_reporting.sql";
    const placementPhase12 = "20990101000000_placements_phase12_dashboard_metrics.sql";
    const legitimatePlacement = "20260916120000_placements_drives.sql";

    expect(
      placementReportingMigrationNames([admissions, academics, legitimatePlacement]),
    ).toEqual([]);
    expect(placementReportingMigrationNames([admissions, placementViolation])).toEqual([
      placementViolation,
    ]);
    expect(placementReportingMigrationNames([placementPhase12])).toEqual([placementPhase12]);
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
