import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildMonitoringObjectKey,
  deriveMonitoringConsent,
  isMonitoringSnapshotExpired,
  monitoringSnapshotRetentionExpiresAt,
  redactMonitoringDossierForCounsellor,
  resolveAssessmentMonitoringCapabilities,
  resolveMonitoringEvidenceState,
  type AssessmentMonitoringDossier,
} from "@/lib/admissions/assessment-monitoring";

const migration = readFileSync(
  path.resolve(
    process.cwd(),
    "supabase/migrations/20261030120000_admissions_assessment_monitoring_evidence.sql",
  ),
  "utf8",
);

function baseDossier(
  overrides: Partial<AssessmentMonitoringDossier> = {},
): AssessmentMonitoringDossier {
  return {
    attemptId: "11111111-1111-4111-8111-111111111111",
    applicationId: null,
    applicantId: null,
    testTitle: "Native MET",
    testCode: "ISSM-NAT-0001",
    attemptStatus: "SUBMITTED",
    officialResultVisible: true,
    officialResult: "PASS",
    officialScore: 1,
    officialMaxScore: 1,
    evaluationStatus: "FINAL",
    cameraRequired: true,
    consentStatus: "GRANTED",
    consentAt: "2026-10-27T00:00:00.000Z",
    eventCount: 2,
    warningCount: 0,
    events: [],
    evidenceState: "AVAILABLE",
    evidenceExpiresAt: "2026-11-06T00:00:00.000Z",
    snapshots: [
      {
        id: "22222222-2222-4222-8222-222222222222",
        capturedAt: "2026-10-27T00:00:00.000Z",
        expiresAt: "2026-11-06T00:00:00.000Z",
        consentCaptured: true,
        expired: false,
        contentType: "image/jpeg",
        imageUrl: null,
        imageUrlExpiresInSeconds: null,
      },
    ],
    capabilities: {
      canViewSummary: true,
      canReviewEvidence: false,
      canViewSnapshots: false,
    },
    ...overrides,
  };
}

describe("assessment monitoring access policy", () => {
  it("gives admins summary, review, and snapshot access by default", () => {
    expect(
      resolveAssessmentMonitoringCapabilities({
        canManageApplications: true,
        admissionsRole: "ADMISSIONS_ADMIN",
        isModuleAdmin: false,
        hasMonitoringReviewGrant: false,
        hasSnapshotGrant: false,
      }),
    ).toEqual({
      canViewSummary: true,
      canReviewEvidence: true,
      canViewSnapshots: true,
    });
  });

  it("requires an explicit monitoring_review grant for managers", () => {
    expect(
      resolveAssessmentMonitoringCapabilities({
        canManageApplications: true,
        admissionsRole: "ADMISSIONS_MANAGER",
        isModuleAdmin: false,
        hasMonitoringReviewGrant: false,
        hasSnapshotGrant: false,
      }).canReviewEvidence,
    ).toBe(false);

    expect(
      resolveAssessmentMonitoringCapabilities({
        canManageApplications: true,
        admissionsRole: "ADMISSIONS_MANAGER",
        isModuleAdmin: false,
        hasMonitoringReviewGrant: true,
        hasSnapshotGrant: false,
      }),
    ).toEqual({
      canViewSummary: true,
      canReviewEvidence: true,
      canViewSnapshots: false,
    });
  });

  it("keeps counsellor snapshots hidden unless separately granted through review path", () => {
    const counsellor = resolveAssessmentMonitoringCapabilities({
      canManageApplications: true,
      admissionsRole: "COUNSELLOR",
      isModuleAdmin: false,
      hasMonitoringReviewGrant: false,
      hasSnapshotGrant: true,
    });
    expect(counsellor).toEqual({
      canViewSummary: true,
      canReviewEvidence: false,
      canViewSnapshots: false,
    });
  });

  it("requires both monitoring review and snapshot grants for non-admin reviewers", () => {
    expect(
      resolveAssessmentMonitoringCapabilities({
        canManageApplications: true,
        admissionsRole: "APPLICATION_REVIEWER",
        isModuleAdmin: false,
        hasMonitoringReviewGrant: true,
        hasSnapshotGrant: true,
      }).canViewSnapshots,
    ).toBe(true);
  });
});

describe("assessment monitoring evidence state", () => {
  it("derives consent from camera events", () => {
    expect(
      deriveMonitoringConsent({ cameraRequired: true, eventTypes: ["CAMERA_GRANTED"] }).status,
    ).toBe("GRANTED");
    expect(
      deriveMonitoringConsent({ cameraRequired: true, eventTypes: ["CAMERA_DENIED"] }).status,
    ).toBe("DENIED");
    expect(deriveMonitoringConsent({ cameraRequired: false, eventTypes: [] }).status).toBe(
      "NOT_REQUIRED",
    );
  });

  it("marks evidence expired after the 10-day retention window", () => {
    const capturedAt = "2026-10-01T00:00:00.000Z";
    const expiresAt = monitoringSnapshotRetentionExpiresAt(capturedAt).toISOString();
    expect(expiresAt).toBe("2026-10-11T00:00:00.000Z");
    expect(
      isMonitoringSnapshotExpired({
        expiresAt,
        now: new Date("2026-10-12T00:00:00.000Z"),
      }),
    ).toBe(true);
    expect(
      resolveMonitoringEvidenceState({
        canViewSnapshots: true,
        snapshots: [{ expiresAt, purgedAt: null }],
        now: new Date("2026-10-12T00:00:00.000Z"),
      }),
    ).toBe("EXPIRED");
  });

  it("hides snapshot payloads from counsellor dossiers", () => {
    const redacted = redactMonitoringDossierForCounsellor(baseDossier());
    expect(redacted.evidenceState).toBe("HIDDEN");
    expect(redacted.snapshots).toEqual([]);
  });

  it("builds institution-scoped private object keys without public URLs", () => {
    expect(
      buildMonitoringObjectKey({
        institutionId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        attemptId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
        snapshotId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
        extension: "jpg",
      }),
    ).toBe(
      "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/cccccccc-cccc-4ccc-8ccc-cccccccccccc.jpg",
    );
  });
});

describe("assessment monitoring evidence migration", () => {
  it("creates private snapshot, grant, and audit tables with least privilege", () => {
    expect(migration).toContain("admission_met_monitoring_snapshots");
    expect(migration).toContain("admission_assessment_monitoring_grants");
    expect(migration).toContain("admission_met_monitoring_access_audit");
    expect(migration).toContain("capability in ('monitoring_review', 'view_snapshots')");
    expect(migration).toContain("admissions_can_view_assessment_monitoring_snapshots");
    expect(migration).toContain("admissions_met_attempt_visible_to_current_user(attempt_id)");
    expect(migration).toContain("admission-met-monitoring");
    expect(migration).toContain("public = false");
    expect(migration).not.toContain("getPublicUrl");
  });

  it("keeps service-role expiry marking and denies authenticated snapshot inserts", () => {
    expect(migration).toContain("admissions_mark_expired_monitoring_snapshots");
    expect(migration).toContain("grant execute on function public.admissions_mark_expired_monitoring_snapshots(integer)");
    expect(migration).toContain("to service_role");
    expect(migration).not.toMatch(
      /create policy admission_met_monitoring_storage_insert[\s\S]*for insert/,
    );
  });
});

const periodicMigration = readFileSync(
  path.resolve(
    process.cwd(),
    "supabase/migrations/20261030170000_admissions_assessment_monitoring_periodic_cleanup.sql",
  ),
  "utf8",
);

describe("assessment monitoring periodic capture and cleanup migration", () => {
  it("adds college-configurable intervals and snapshot log events", () => {
    expect(periodicMigration).toContain("snapshot_interval_minutes");
    expect(periodicMigration).toContain("snapshot_interval_minutes in (1, 2, 3, 5)");
    expect(periodicMigration).toContain("default 3");
    expect(periodicMigration).toContain("SNAPSHOT_CAPTURED");
    expect(periodicMigration).toContain("SNAPSHOT_UPLOAD_FAILED");
  });

  it("adds cleanup ledger and service-role purge helpers without extending retention", () => {
    expect(periodicMigration).toContain("admission_met_monitoring_cleanup_runs");
    expect(periodicMigration).toContain("admissions_list_expired_monitoring_snapshots");
    expect(periodicMigration).toContain("admissions_mark_monitoring_snapshot_purged");
    expect(periodicMigration).toContain("expires_at <= now()");
  });
});

describe("assessment monitoring migration version allocation", () => {
  const migrationsDir = path.resolve(process.cwd(), "supabase/migrations");
  const names = readdirSync(migrationsDir).filter((name) => name.endsWith(".sql"));
  const sequence = [
    "20261030120000_admissions_assessment_monitoring_evidence.sql",
    "20261030170000_admissions_assessment_monitoring_periodic_cleanup.sql",
    "20261030180000_admissions_assessment_monitoring_service_grants.sql",
  ];

  it("keeps the reviewed SQL order on free versions after production 30130000", () => {
    for (const name of sequence) {
      expect(names).toContain(name);
    }
    expect(sequence[0] < sequence[1]).toBe(true);
    expect(sequence[1] < sequence[2]).toBe(true);
    expect(names.filter((name) => name.startsWith("20261030130000"))).toEqual([]);
    expect(names.filter((name) => name.startsWith("20261030140000"))).toEqual([]);
    expect(names.filter((name) => name.startsWith("20261030150000"))).toEqual([]);
    expect(names.filter((name) => name.startsWith("20261030160000"))).toEqual([]);
    expect(names.filter((name) => name.startsWith("20261030170000"))).toEqual([sequence[1]]);
    expect(names.filter((name) => name.startsWith("20261030180000"))).toEqual([sequence[2]]);
  });
});

describe("snapshot interval normalization", () => {
  it("defaults invalid intervals to 3 minutes", async () => {
    const { normalizeSnapshotIntervalMinutes } = await import(
      "@/lib/admissions/assessment-monitoring"
    );
    expect(normalizeSnapshotIntervalMinutes(3)).toBe(3);
    expect(normalizeSnapshotIntervalMinutes(4)).toBe(3);
    expect(normalizeSnapshotIntervalMinutes("2")).toBe(2);
  });
});
