"use client";
import { formatDisplayDateTime } from "@/lib/datetime/display-format";

import { useMemo } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { IssmDataTable } from "@/components/datatable/issm-data-table";
import {
  AdmissionsEmptyState,
  AdmissionsErrorState,
  AdmissionsField,
  AdmissionsFilterBar,
  AdmissionsProcessDeskChrome,
  AdmissionsSectionCard,
  AdmissionsStatusBadge,
  admissionsControlClassName,
} from "@/components/admissions/ui";
import { OPERATIONAL_QUEUE_UNIVERSITY_UNSET } from "@/lib/admissions/operational-queue";
import type { OperationalQueueRow } from "@/server/services/admissions/operational-queues";
import type { IssmDataTableColumn } from "@/lib/datatable/initialize-datatable";

export type OperationalQueueFilterOption = {
  value: string;
  label: string;
};

function formatDateTime(value: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return formatDisplayDateTime(date);
}

export function OperationalQueueWorkspace({
  title: _title,
  description: _description,
  basePath,
  queueParam = "queue",
  activeQueue,
  filters,
  rows,
  universities,
  awardingUniversityId = "",
  configured,
  loadError,
  roleLabel: _roleLabel,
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
  const activeLabel = filters.find((f) => f.value === activeQueue)?.label ?? "Queue";

  const columns = useMemo<IssmDataTableColumn<OperationalQueueRow>[]>(
    () => [
      { key: "application", label: "Application", getValue: (row) => row.applicationNumber },
      { key: "applicant", label: "Applicant", getValue: (row) => row.applicantName },
      { key: "programme", label: "Programme", getValue: (row) => row.programmeName },
      { key: "status", label: "Status", getValue: (row) => row.statusLabel },
      { key: "updated", label: "Updated", getValue: (row) => row.updatedAt ?? "" },
      { key: "actions", label: "Action", sortable: false, getValue: () => "" },
    ],
    [],
  );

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
    <div className="max-w-full min-w-0 space-y-4 overflow-x-hidden">
      <AdmissionsProcessDeskChrome fallbackHref="/admissions/dashboard" />

      <div className="rounded-[2px] border border-[var(--issm-line)] bg-[var(--issm-surface)] p-2.5 shadow-[var(--issm-shadow-soft)]">
        <AdmissionsFilterBar>
          {universities ? (
            <AdmissionsField
              id="awardingUniversityId"
              label="University"
              className="min-w-0 w-full basis-full sm:min-w-[12rem] sm:w-auto sm:flex-1"
            >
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
              className="rounded-[2px]"
              variant={activeQueue === filter.value ? "default" : "outline"}
              onClick={() => setQueue(filter.value)}
            >
              {filter.label}
            </Button>
          ))}
        </AdmissionsFilterBar>
      </div>

      {!configured ? <AdmissionsErrorState description="This page cannot be loaded right now. Try again later or contact your administrator." /> : null}
      {loadError ? <AdmissionsErrorState description={loadError} /> : null}

      <AdmissionsSectionCard
        description={`${activeLabel} · ${rows.length} application${rows.length === 1 ? "" : "s"}`}
        className="rounded-[2px]"
      >
        {rows.length === 0 ? (
          <AdmissionsEmptyState title={emptyTitle} description={emptyDescription} />
        ) : (
          <IssmDataTable
            tableId="admissions-operational-queue"
            mode="client"
            columnSort={false}
            rows={rows}
            columns={columns}
            getRowKey={(row) => row.applicationId}
            defaultPageSize={25}
            searchPlaceholder="Search application, applicant, programme…"
            emptyMessage={emptyTitle}
            renderRow={(row) => (
              <>
                <td className="font-mono text-[11px]">{row.applicationNumber}</td>
                <td className="text-[12px] font-semibold">{row.applicantName}</td>
                <td className="text-[11px]">{row.programmeName}</td>
                <td>
                  <AdmissionsStatusBadge label={row.statusLabel} tone="info" />
                </td>
                <td className="whitespace-nowrap text-[11px]">{formatDateTime(row.updatedAt)}</td>
                <td>
                  <Button
                    asChild
                    size="sm"
                    className="h-8 rounded-[2px] bg-[var(--issm-brand)] px-3 text-[11px] font-semibold text-white hover:bg-[var(--issm-brand-dark)]"
                  >
                    <Link href={row.href}>Open</Link>
                  </Button>
                </td>
              </>
            )}
          />
        )}
      </AdmissionsSectionCard>
    </div>
  );
}
