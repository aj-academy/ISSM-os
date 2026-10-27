import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

const route = readFileSync(
  path.resolve(
    process.cwd(),
    "src/app/api/internal/admissions-monitoring-snapshot-cleanup/route.ts",
  ),
  "utf8",
);
const service = readFileSync(
  path.resolve(
    process.cwd(),
    "src/server/services/admissions/assessment-monitoring-cleanup.ts",
  ),
  "utf8",
);

describe("monitoring snapshot cleanup worker", () => {
  it("requires cron auth and an explicit retention approval flag", () => {
    expect(route).toContain("isCronAuthorized");
    expect(route).toContain("purgeExpiredMonitoringSnapshots");
    expect(service).toContain("ADMISSIONS_MONITORING_SNAPSHOT_CLEANUP_ENABLED");
    expect(service).toContain("RETENTION_POLICY_NOT_APPROVED");
    expect(service).toContain("admissions_list_expired_monitoring_snapshots");
    expect(service).toContain("admissions_mark_monitoring_snapshot_purged");
    expect(service).toContain("storage.from(bucket).remove");
  });

  it("never deletes academic attempt rows or access audits", () => {
    expect(service).not.toMatch(/from\("admission_met_attempts"\)\.delete/);
    expect(service).not.toMatch(/from\("admission_met_monitoring_access_audit"\)\.delete/);
    expect(service).not.toMatch(/from\("admission_met_monitoring_events"\)\.delete/);
  });
});
