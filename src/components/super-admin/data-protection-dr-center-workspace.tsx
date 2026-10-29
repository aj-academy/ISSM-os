"use client";

import type { BackupJobSummary, DrCenterReadiness } from "@/lib/disaster-recovery/backup-types";
import { formatDurationMs } from "@/lib/disaster-recovery/rpo-rto";
import {
  DataProtectionEmptyState,
  DataProtectionSummaryStrip,
} from "@/components/super-admin/data-protection/ui";

function verificationLabel(job: BackupJobSummary): string {
  if (job.verificationStatus === "RESTORE_TESTED") return "RESTORE_TESTED";
  if (job.verificationStatus === "OFFSITE_VERIFIED" || job.offsiteVerified === true) {
    return "OFFSITE_VERIFIED";
  }
  if (job.verificationStatus === "BACKUP_COMPLETED") return "BACKUP_COMPLETED";
  if (job.status === "COMPLETED") {
    return "COMPLETED (not offsite-verified)";
  }
  return job.verificationStatus ?? "NOT_VERIFIED";
}

function boolOrUnknown(value: boolean | null | undefined): string {
  if (value === true) return "Within target";
  if (value === false) return "Outside target";
  return "NOT MEASURED";
}

export function DataProtectionDrCenterWorkspace({
  readiness,
  jobs,
  jobsMessage,
  enabled = false,
}: {
  readiness: DrCenterReadiness;
  jobs: BackupJobSummary[];
  jobsMessage?: string | null;
  enabled?: boolean;
}) {
  if (!enabled) {
    return (
      <div className="space-y-4">
        <DataProtectionEmptyState
          title="Disaster Recovery Center not yet enabled"
          description="Backup inventory, encryption readiness, restore drills, and alerts stay unavailable while ISSM_DR_CENTER_ENABLED is off. No backups or restores run from this page. Physical purge is not available."
        />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <DataProtectionSummaryStrip
        ariaLabel="Disaster recovery summary"
        items={[
          {
            label: "Last DB backup",
            value: readiness.lastSuccessfulDatabaseBackupAt ? 1 : 0,
            hint: readiness.lastSuccessfulDatabaseBackupAt
              ? readiness.lastSuccessfulDatabaseBackupAt.slice(0, 19)
              : "None verified",
          },
          {
            label: "Storage bytes",
            value: readiness.storageByteCoverage === "FULL" ? 1 : 0,
            hint: readiness.storageByteCoverage,
          },
          {
            label: "Freshness",
            value: readiness.backupFreshnessMs != null ? 1 : 0,
            hint: formatDurationMs(readiness.backupFreshnessMs),
          },
          {
            label: "Offsite verified",
            value: readiness.offsiteVerificationHistoryCount,
            hint: readiness.offsiteProvider,
          },
          {
            label: "Restore tested",
            value: readiness.lastRestoreTestAt ? 1 : 0,
            hint: readiness.lastRestoreTestStatus ?? "NOT_VERIFIED",
          },
          {
            label: "Open alerts",
            value: readiness.openAlertCount,
            hint: readiness.failedJobCount ? `${readiness.failedJobCount} failed` : "—",
          },
        ]}
      />

      <p className="m-0 text-sm text-muted-foreground">
        Phase 6C Disaster Recovery Center. Scheduling and DR Center stay disabled by default.
        Restore execution is not available from this UI. Physical purge authorized: No. Do not
        treat BACKUP_COMPLETED, OFFSITE_VERIFIED, and RESTORE_TESTED as equivalent. Metrics are
        not invented.
      </p>

      <section className="rounded-[12px] border border-[var(--issm-line)] bg-white p-4">
        <h3 className="m-0 text-sm font-semibold">Recovery readiness</h3>
        <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-xs uppercase text-muted-foreground">Encryption key version</dt>
            <dd className="m-0 font-mono text-xs">
              {readiness.encryptionKeyVersion ?? "NOT CONFIGURED"}
            </dd>
          </div>
          <div>
            <dt className="text-xs uppercase text-muted-foreground">Worker heartbeat</dt>
            <dd className="m-0 font-mono text-xs">
              {readiness.workerHeartbeatAt ?? "No heartbeat recorded"}
            </dd>
          </div>
          <div>
            <dt className="text-xs uppercase text-muted-foreground">Database adapter</dt>
            <dd className="m-0">
              {readiness.databaseAdapterConfigured ? "Configured" : "NOT CONFIGURED"}
            </dd>
          </div>
          <div>
            <dt className="text-xs uppercase text-muted-foreground">Storage-byte coverage</dt>
            <dd className="m-0">{readiness.storageByteCoverage}</dd>
          </div>
          <div>
            <dt className="text-xs uppercase text-muted-foreground">Failed / overdue</dt>
            <dd className="m-0">
              {readiness.failedJobCount} failed · {readiness.overdueJobCount} overdue
            </dd>
          </div>
          <div>
            <dt className="text-xs uppercase text-muted-foreground">Last restore test</dt>
            <dd className="m-0 font-mono text-xs">
              {readiness.lastRestoreTestAt?.slice(0, 19) ?? "NOT CONFIGURED / none"}
            </dd>
          </div>
        </dl>
      </section>

      <section className="rounded-[12px] border border-[var(--issm-line)] bg-white p-4">
        <h3 className="m-0 text-sm font-semibold">RPO / RTO (targets vs lab measurements)</h3>
        <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-xs uppercase text-muted-foreground">Target RPO</dt>
            <dd className="m-0">{formatDurationMs(readiness.rpoRto.targetRpoMs)}</dd>
          </div>
          <div>
            <dt className="text-xs uppercase text-muted-foreground">Measured recovery-point age</dt>
            <dd className="m-0">
              {formatDurationMs(readiness.rpoRto.recoveryPointAgeMs)} ·{" "}
              {boolOrUnknown(readiness.rpoRto.rpoWithinTarget)}
            </dd>
          </div>
          <div>
            <dt className="text-xs uppercase text-muted-foreground">Target RTO</dt>
            <dd className="m-0">{formatDurationMs(readiness.rpoRto.targetRtoMs)}</dd>
          </div>
          <div>
            <dt className="text-xs uppercase text-muted-foreground">Measured restore duration</dt>
            <dd className="m-0">
              {formatDurationMs(readiness.rpoRto.measuredRestoreDurationMs)} ·{" "}
              {boolOrUnknown(readiness.rpoRto.rtoWithinTarget)}
            </dd>
          </div>
        </dl>
        <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-muted-foreground">
          {readiness.rpoRto.notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      </section>

      <section className="rounded-[12px] border border-[var(--issm-line)] bg-white p-4">
        <h3 className="m-0 text-sm font-semibold">Pending configuration</h3>
        <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-muted-foreground">
          {!readiness.encryptionConfigured ? (
            <li>Backup encryption key (server-only secret store)</li>
          ) : null}
          {readiness.offsiteProvider === "NOT_CONFIGURED" ? (
            <li>Offsite provider (S3-compatible or local staging lab)</li>
          ) : null}
          {!readiness.databaseAdapterConfigured ? (
            <li>pg_dump path and authorized database URL on the worker host</li>
          ) : null}
          {!readiness.storageAdapterConfigured ? (
            <li>Storage-byte backup flag and dedicated storage credentials (worker host)</li>
          ) : null}
          {!readiness.workerEnabled ? <li>Backup worker enable flag (default OFF)</li> : null}
          {!readiness.scheduleEnabled ? <li>Backup schedule enable flag (default OFF)</li> : null}
          {!readiness.lastRestoreTestAt ? (
            <li>Isolated restore drill (RESTORE_TESTED) not yet recorded</li>
          ) : null}
        </ul>
        {readiness.warnings.length > 0 ? (
          <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-muted-foreground">
            {readiness.warnings.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
        ) : null}
      </section>

      <section className="rounded-[12px] border border-[var(--issm-line)] bg-white p-4">
        <h3 className="m-0 text-sm font-semibold">Open alerts</h3>
        {readiness.openAlerts.length === 0 ? (
          <p className="mt-2 text-sm text-muted-foreground">
            No open alerts loaded. Live notification delivery remains suppressed
            (SUPPRESSED_DEV).
          </p>
        ) : (
          <ul className="mt-3 space-y-2 text-sm">
            {readiness.openAlerts.map((alert) => (
              <li key={alert.id} className="text-muted-foreground">
                <span className="font-medium text-foreground">{alert.severity}</span>
                {" · "}
                {alert.title}
                {" — "}
                {alert.message}
                <span className="ml-2 font-mono text-xs">({alert.deliveryStatus})</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-[12px] border border-[var(--issm-line)] bg-white p-4">
        <h3 className="m-0 text-sm font-semibold">Coverage exclusions</h3>
        <ul className="mt-3 space-y-2 text-sm">
          {readiness.coverageExclusions.map((entry) => (
            <li key={entry.area} className="text-muted-foreground">
              <span className="font-medium text-foreground">{entry.level}</span>
              {" · "}
              {entry.area}
              {" — "}
              {entry.notes}
            </li>
          ))}
        </ul>
      </section>

      <section className="rounded-[12px] border border-[var(--issm-line)] bg-white p-4">
        <h3 className="m-0 text-sm font-semibold">Encrypted artifact / backup history</h3>
        {jobsMessage ? (
          <p className="mt-2 text-sm text-amber-800">{jobsMessage}</p>
        ) : null}
        {jobs.length === 0 ? (
          <p className="mt-2 text-sm text-muted-foreground">
            No backup jobs recorded. Expected until a dedicated worker runs an authorized backup.
            No live restore control is offered here.
          </p>
        ) : (
          <div className="mt-3 min-w-0 max-w-full overflow-x-auto max-[1024px]:[contain:inline-size]">
            <table className="min-w-full text-left text-sm">
              <thead className="border-b border-[var(--issm-line)] text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="px-2 py-2">Type</th>
                  <th className="px-2 py-2">Job status</th>
                  <th className="px-2 py-2">Verification</th>
                  <th className="px-2 py-2">DB / Storage</th>
                  <th className="px-2 py-2">Artifacts</th>
                  <th className="px-2 py-2">Key</th>
                  <th className="px-2 py-2">Error</th>
                </tr>
              </thead>
              <tbody>
                {jobs.map((job) => (
                  <tr key={job.id} className="border-b border-[var(--issm-line)] last:border-0">
                    <td className="px-2 py-2">{job.backupType}</td>
                    <td className="px-2 py-2">{job.status}</td>
                    <td className="px-2 py-2 font-mono text-xs">{verificationLabel(job)}</td>
                    <td className="px-2 py-2 text-xs">
                      {(job.databaseExportStatus ?? "—") + " / " + (job.storageExportStatus ?? "—")}
                    </td>
                    <td className="px-2 py-2">{job.artifactCount}</td>
                    <td className="px-2 py-2 font-mono text-xs">{job.keyVersion ?? "—"}</td>
                    <td className="px-2 py-2 text-muted-foreground">
                      {job.failureClassification ?? job.errorClass ?? "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="rounded-[12px] border border-[var(--issm-line)] bg-white p-4">
        <h3 className="m-0 text-sm font-semibold">Restore drill history</h3>
        {readiness.recentRestoreDrills.length === 0 ? (
          <p className="mt-2 text-sm text-muted-foreground">
            No restore drills recorded. RESTORE_TESTED is only set after isolated recovery
            verification — not checksum alone.
          </p>
        ) : (
          <div className="mt-3 min-w-0 max-w-full overflow-x-auto max-[1024px]:[contain:inline-size]">
            <table className="min-w-full text-left text-sm">
              <thead className="border-b border-[var(--issm-line)] text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="px-2 py-2">Status</th>
                  <th className="px-2 py-2">Verification</th>
                  <th className="px-2 py-2">Duration</th>
                  <th className="px-2 py-2">DB</th>
                  <th className="px-2 py-2">Storage objs</th>
                  <th className="px-2 py-2">Error</th>
                </tr>
              </thead>
              <tbody>
                {readiness.recentRestoreDrills.map((drill) => (
                  <tr key={drill.id} className="border-b border-[var(--issm-line)] last:border-0">
                    <td className="px-2 py-2">{drill.status}</td>
                    <td className="px-2 py-2 font-mono text-xs">{drill.verificationStatus}</td>
                    <td className="px-2 py-2">{formatDurationMs(drill.durationMs)}</td>
                    <td className="px-2 py-2">{drill.databaseRestored ? "Yes" : "No"}</td>
                    <td className="px-2 py-2">{drill.storageObjectsVerified}</td>
                    <td className="px-2 py-2 text-muted-foreground">{drill.errorClass ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
