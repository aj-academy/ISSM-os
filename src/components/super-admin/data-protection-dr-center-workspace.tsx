"use client";

import type { BackupJobSummary, DrCenterReadiness } from "@/lib/disaster-recovery/backup-types";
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
  // Prior branch already returned when offsiteVerified === true.
  if (job.status === "COMPLETED") {
    return "COMPLETED (not offsite-verified)";
  }
  return job.verificationStatus ?? "NOT_VERIFIED";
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
          description="Backup inventory, encryption readiness, and offsite status stay unavailable while ISSM_DR_CENTER_ENABLED is off. No backups run from this page. Physical purge is not available."
        />
      </div>
    );
  }

  const failed = jobs.filter((j) => j.status === "FAILED").length;
  const offsiteVerified = jobs.filter(
    (j) => j.offsiteVerified === true || j.verificationStatus === "OFFSITE_VERIFIED",
  ).length;
  const restoreTested = jobs.filter((j) => j.verificationStatus === "RESTORE_TESTED").length;

  return (
    <div className="space-y-4">
      <DataProtectionSummaryStrip
        ariaLabel="Disaster recovery summary"
        items={[
          {
            label: "Last backup",
            value: readiness.lastSuccessfulBackupAt ? 1 : 0,
            hint: readiness.lastSuccessfulBackupAt
              ? readiness.lastSuccessfulBackupAt.slice(0, 19)
              : "None verified",
          },
          {
            label: "Encryption",
            value: readiness.encryptionConfigured ? 1 : 0,
            hint: readiness.encryptionConfigured ? "Configured" : "Missing",
          },
          {
            label: "Offsite verified",
            value: offsiteVerified,
            hint: readiness.offsiteProvider,
          },
          {
            label: "Worker",
            value: readiness.workerEnabled ? 1 : 0,
            hint: readiness.workerEnabled ? "Flag ON" : "OFF",
          },
          {
            label: "Schedule",
            value: readiness.scheduleEnabled ? 1 : 0,
            hint: readiness.scheduleEnabled ? "Enabled" : "Disabled",
          },
          { label: "Failed jobs", value: failed },
        ]}
      />

      <p className="m-0 text-sm text-muted-foreground">
        Phase 6B worker foundation. Scheduling and DR Center stay disabled by default. Restore
        execution is not available from this UI. Physical purge authorized: No. Do not treat
        BACKUP_COMPLETED, OFFSITE_VERIFIED, and RESTORE_TESTED as equivalent.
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
            <dt className="text-xs uppercase text-muted-foreground">Database adapter</dt>
            <dd className="m-0">
              {readiness.databaseAdapterConfigured ? "Configured" : "NOT CONFIGURED"}
            </dd>
          </div>
          <div>
            <dt className="text-xs uppercase text-muted-foreground">Storage-byte coverage</dt>
            <dd className="m-0">
              {readiness.storageAdapterConfigured ? "Adapter configured" : "NOT CONFIGURED"}
            </dd>
          </div>
          <div>
            <dt className="text-xs uppercase text-muted-foreground">Offsite provider</dt>
            <dd className="m-0">{readiness.offsiteProvider}</dd>
          </div>
          <div>
            <dt className="text-xs uppercase text-muted-foreground">Worker heartbeat</dt>
            <dd className="m-0 font-mono text-xs">
              {readiness.workerHeartbeatAt ?? "No heartbeat recorded"}
            </dd>
          </div>
          <div>
            <dt className="text-xs uppercase text-muted-foreground">Restore tested jobs</dt>
            <dd className="m-0">{restoreTested}</dd>
          </div>
        </dl>
        {readiness.warnings.length > 0 ? (
          <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-muted-foreground">
            {readiness.warnings.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
        ) : null}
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
        </ul>
      </section>

      <section className="rounded-[12px] border border-[var(--issm-line)] bg-white p-4">
        <h3 className="m-0 text-sm font-semibold">Backup coverage model</h3>
        <ul className="mt-3 space-y-2 text-sm">
          {readiness.coverage.map((entry) => (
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
        <h3 className="m-0 text-sm font-semibold">Backup history and audit trail</h3>
        {jobsMessage ? (
          <p className="mt-2 text-sm text-amber-800">{jobsMessage}</p>
        ) : null}
        {jobs.length === 0 ? (
          <p className="mt-2 text-sm text-muted-foreground">
            No backup jobs recorded. This is expected until a dedicated worker runs an authorized
            backup. Metrics are not invented. No live restore control is offered here.
          </p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="min-w-full text-left text-sm">
              <thead className="border-b border-[var(--issm-line)] text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="px-2 py-2">Type</th>
                  <th className="px-2 py-2">Job status</th>
                  <th className="px-2 py-2">Verification</th>
                  <th className="px-2 py-2">DB / Storage</th>
                  <th className="px-2 py-2">Offsite</th>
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
                    <td className="px-2 py-2">{job.offsiteProvider}</td>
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
    </div>
  );
}
