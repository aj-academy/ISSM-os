"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  AdmissionsDataTable,
  AdmissionsEmptyState,
  AdmissionsErrorState,
  AdmissionsField,
  AdmissionsFilterBar,
  AdmissionsPageHeader,
  AdmissionsSectionCard,
  AdmissionsStatusBadge,
  admissionsControlClassName,
} from "@/components/admissions/ui";
import { OPERATIONAL_QUEUE_UNIVERSITY_UNSET } from "@/lib/admissions/operational-queue";
import type { OperationalQueueRow } from "@/server/services/admissions/operational-queues";

export type OperationalQueueFilterOption = {
  value: string;
  label: string;
};

function formatDateTime(value: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function OperationalQueueWorkspace({
  title,
  description,
  basePath,
  queueParam = "queue",
  activeQueue,
  filters,
  rows,
  universities,
  awardingUniversityId = "",
  configured,
  loadError,
  roleLabel,
  emptyTitle = "Nothing in this queue",
  emptyDescription = "No applications match this operational queue right now.",
}: {
  title: string;
  description?: string;
  basePath: string;
  queueParam?: string;
  activeQueue: string;
  filters: OperationalQueueFilterOption[];
  rows: OperationalQueueRow[];
  universities?: Array<{ id: string; name: string }>;
  awardingUniversityId?: string;
  configured: boolean;
  loadError?: string;
  roleLabel: string;
  emptyTitle?: string;
  emptyDescription?: string;
}) {
  const router = useRouter();

  function setQueue(next: string) {
    const url = new URL(window.location.href);
    url.pathname = basePath;
    url.searchParams.set(queueParam, next);
    router.push(`${url.pathname}?${url.searchParams.toString()}`);
  }

  function setUniversity(value: string) {
    const url = new URL(window.location.href);
    url.pathname = basePath;
    if (value) url.searchParams.set("awardingUniversityId", value);
    else url.searchParams.delete("awardingUniversityId");
    router.push(`${url.pathname}?${url.searchParams.toString()}`);
  }

  return (
    <div className="space-y-4">
      <AdmissionsPageHeader
        title={title}
        description={description}
        meta={<span className="text-xs text-[var(--issm-muted)]">{roleLabel}</span>}
      />

      <AdmissionsFilterBar>
        {universities ? (
          <AdmissionsField id="awardingUniversityId" label="University" className="min-w-0 w-full basis-full sm:min-w-[12rem] sm:w-auto sm:flex-1">
            <select
              id="awardingUniversityId"
              className={admissionsControlClassName}
              value={awardingUniversityId}
              onChange={(event) => setUniversity(event.target.value)}
            >
              <option value="">All Universities</option>
              <option value={OPERATIONAL_QUEUE_UNIVERSITY_UNSET}>University Not Set</option>
              {universities.map((university) => (
                <option key={university.id} value={university.id}>
                  {university.name}
                </option>
              ))}
            </select>
          </AdmissionsField>
        ) : null}
        {filters.map((filter) => (
          <Button
            key={filter.value}
            type="button"
            size="sm"
            variant={activeQueue === filter.value ? "default" : "outline"}
            onClick={() => setQueue(filter.value)}
          >
            {filter.label}
          </Button>
        ))}
      </AdmissionsFilterBar>

      {!configured ? (
        <AdmissionsErrorState description="Database is not configured." />
      ) : null}

      {loadError ? <AdmissionsErrorState description={loadError} /> : null}

      <AdmissionsSectionCard
        title={filters.find((f) => f.value === activeQueue)?.label ?? title}
        description={`${rows.length} application${rows.length === 1 ? "" : "s"}`}
      >
        {rows.length === 0 ? (
          <AdmissionsEmptyState title={emptyTitle} description={emptyDescription} />
        ) : (
          <AdmissionsDataTable>
            <thead className="border-b border-[var(--issm-line)] text-[11px] uppercase tracking-wide text-[var(--issm-muted)]">
              <tr>
                <th className="px-2 py-2 font-semibold">Application</th>
                <th className="px-2 py-2 font-semibold">Applicant</th>
                <th className="px-2 py-2 font-semibold">Programme</th>
                <th className="px-2 py-2 font-semibold">Status</th>
                <th className="px-2 py-2 font-semibold">Updated</th>
                <th className="px-2 py-2 font-semibold">Action</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.applicationId} className="border-b border-[var(--issm-line)]">
                  <td className="px-2 py-3 font-mono text-xs">{row.applicationNumber}</td>
                  <td className="px-2 py-3 font-semibold">{row.applicantName}</td>
                  <td className="px-2 py-3">{row.programmeName}</td>
                  <td className="px-2 py-3">
                    <AdmissionsStatusBadge label={row.statusLabel} tone="info" />
                  </td>
                  <td className="px-2 py-3">{formatDateTime(row.updatedAt)}</td>
                  <td className="px-2 py-3">
                    <Button asChild size="sm" variant="outline">
                      <Link href={row.href}>Open</Link>
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </AdmissionsDataTable>
        )}
      </AdmissionsSectionCard>
    </div>
  );
}
