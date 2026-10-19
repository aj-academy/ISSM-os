"use client";

import type { BackupJobSummary, DrCenterReadiness } from "@/lib/disaster-recovery/backup-types";
import {
  DataProtectionEmptyState,
  DataProtectionSummaryStrip,
} from "@/components/super-admin/data-protection/ui";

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
  const completed = jobs.filter((j) => j.status === "COMPLETED").length;

  return (
    <div className="space-y-4">
      <DataProtectionSummaryStrip
        ariaLabel="Disaster recovery summary"
        items={[
          {
            label: "Center ready",
            value: readiness.code === "OK" ? 1 : 0,
            hint: readiness.code === "OK" ? "Ready" : "Not configured",
          },
          {
            label: "Encryption",
            value: readiness.encryptionConfigured ? 1 : 0,
            hint: readiness.encryptionConfigured ? "Configured" : "Missing",
          },
          {
            label: "Offsite ready",
            value: readiness.offsiteProvider === "NOT_CONFIGURED" ? 0 : 1,
            hint: readiness.offsiteProvider,
          },
          {
            label: "Schedule",
            value: readiness.scheduleEnabled ? 1 : 0,
            hint: readiness.scheduleEnabled ? "Enabled" : "Disabled",
          },
          { label: "Completed", value: completed },
          { label: "Failed", value: failed },
        ]}
      />

      <p className="m-0 text-sm text-muted-foreground">
        Phase 6A foundation only. Scheduling is disabled by default. Restore execution is not
        available. Physical purge authorized: No.
      </p>

      <section className="rounded-[12px] border border-[var(--issm-line)] bg-white p-4">
        <h3 className="m-0 text-sm font-semibold">Configuration readiness</h3>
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
            <dt className="text-xs uppercase text-muted-foreground">Storage adapter</dt>
            <dd className="m-0">
              {readiness.storageAdapterConfigured ? "Configured" : "NOT CONFIGURED"}
            </dd>
          </div>
          <div>
            <dt className="text-xs uppercase text-muted-foreground">Offsite provider</dt>
            <dd className="m-0">{readiness.offsiteProvider}</dd>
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
        <h3 className="m-0 text-sm font-semibold">Backup history</h3>
        {jobsMessage ? (
          <p className="mt-2 text-sm text-amber-800">{jobsMessage}</p>
        ) : null}
        {jobs.length === 0 ? (
          <p className="mt-2 text-sm text-muted-foreground">
            No backup jobs recorded. This is expected until a dedicated worker runs an authorized
            backup. Metrics are not invented.
          </p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="min-w-full text-left text-sm">
              <thead className="border-b border-[var(--issm-line)] text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="px-2 py-2">Type</th>
                  <th className="px-2 py-2">Status</th>
                  <th className="px-2 py-2">Offsite</th>
                  <th className="px-2 py-2">Verified</th>
                  <th className="px-2 py-2">Key</th>
                  <th className="px-2 py-2">Error</th>
                </tr>
              </thead>
              <tbody>
                {jobs.map((job) => (
                  <tr key={job.id} className="border-b border-[var(--issm-line)] last:border-0">
                    <td className="px-2 py-2">{job.backupType}</td>
                    <td className="px-2 py-2">{job.status}</td>
                    <td className="px-2 py-2">{job.offsiteProvider}</td>
                    <td className="px-2 py-2">
                      {job.offsiteVerified === true
                        ? "Yes"
                        : job.offsiteVerified === false
                          ? "No"
                          : "—"}
                    </td>
                    <td className="px-2 py-2 font-mono text-xs">{job.keyVersion ?? "—"}</td>
                    <td className="px-2 py-2 text-muted-foreground">{job.errorClass ?? "—"}</td>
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
