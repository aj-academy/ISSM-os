"use client";
import { formatDisplayDate, formatDisplayTime } from "@/lib/datetime/display-format";

import { useMemo } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { IssmDataTable } from "@/components/datatable/issm-data-table";
import { type AdmissionInterview } from "@/types/admissions";
import {
  AdmissionsEmptyState,
  AdmissionsErrorState,
  AdmissionsField,
  AdmissionsFilterBar,
  AdmissionsProcessDeskChrome,
  AdmissionsSectionCard,
  AdmissionsStatusBadge,
  admissionsControlClassName,
  toneForInterviewStatus,
} from "@/components/admissions/ui";
import { OPERATIONAL_QUEUE_UNIVERSITY_UNSET } from "@/lib/admissions/operational-queue";
import type { IssmDataTableColumn } from "@/lib/datatable/initialize-datatable";
import { ISSM_DATA_TABLE_PAGE_SIZES } from "@/lib/datatable/initialize-datatable";

function formatDate(value: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return formatDisplayDate(date);
}

function formatTime(value: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return formatDisplayTime(date);
}

function interviewerLabel(interview: AdmissionInterview) {
  const names = interview.interviewer_names?.filter(Boolean) ?? [];
  if (names.length === 0) return "—";
  if (names.length === 1) return names[0];
  if (names.length === 2) return names.join(", ");
  return `${names[0]} +${names.length - 1}`;
}

export function AdmissionsInterviewsWorkspace({
  interviews,
  total = interviews.length,
  page = 1,
  pageSize = 50,
  filter,
  universities,
  awardingUniversityId = "",
  configured,
  loadError,
  roleLabel: _roleLabel,
}: {
  interviews: AdmissionInterview[];
  total?: number;
  page?: number;
  pageSize?: number;
  filter: "all" | "mine" | "upcoming";
  universities?: Array<{ id: string; name: string }>;
  awardingUniversityId?: string;
  configured: boolean;
  loadError?: string;
  roleLabel: string;
}) {
  const router = useRouter();

  const columns = useMemo<IssmDataTableColumn<AdmissionInterview>[]>(
    () => [
      {
        key: "applicant",
        label: "Applicant",
        getValue: (row) => row.applicant_name ?? "",
      },
      {
        key: "application",
        label: "Application No.",
        getValue: (row) => row.application_number ?? "",
      },
      {
        key: "interviewer",
        label: "Interviewer",
        getValue: (row) => interviewerLabel(row),
      },
      { key: "round", label: "Round", getValue: (row) => row.round_name ?? "" },
      { key: "date", label: "Date", getValue: (row) => row.scheduled_at ?? "" },
      { key: "time", label: "Time", getValue: (row) => row.scheduled_at ?? "" },
      { key: "status", label: "Status", getValue: (row) => row.status },
      { key: "actions", label: "Action", sortable: false, getValue: () => "" },
    ],
    [],
  );

  const setFilter = (next: "all" | "mine" | "upcoming") => {
    const url = new URL(window.location.href);
    if (next === "all") {
      url.searchParams.delete("filter");
    } else {
      url.searchParams.set("filter", next);
    }
    url.searchParams.delete("page");
    router.push(`${url.pathname}?${url.searchParams.toString()}`);
  };

  const setUniversity = (value: string) => {
    const url = new URL(window.location.href);
    if (value) url.searchParams.set("awardingUniversityId", value);
    else url.searchParams.delete("awardingUniversityId");
    url.searchParams.delete("page");
    router.push(`${url.pathname}?${url.searchParams.toString()}`);
  };

  const setPage = (next: number, nextPageSize = pageSize) => {
    const url = new URL(window.location.href);
    if (next <= 1) url.searchParams.delete("page");
    else url.searchParams.set("page", String(next));
    if (nextPageSize !== 50) url.searchParams.set("pageSize", String(nextPageSize));
    else url.searchParams.delete("pageSize");
    router.push(`${url.pathname}?${url.searchParams.toString()}`);
  };

  return (
    <div className="max-w-full min-w-0 space-y-4 overflow-x-hidden">
      <AdmissionsProcessDeskChrome fallbackHref="/admissions/dashboard" />

      <div className="rounded-[2px] border border-[var(--issm-line)] bg-[var(--issm-surface)] p-2.5 shadow-[var(--issm-shadow-soft)]">
        <AdmissionsFilterBar className="gap-2">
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
          {(
            [
              ["all", "All"],
              ["mine", "Mine"],
              ["upcoming", "Upcoming"],
            ] as const
          ).map(([value, label]) => (
            <Button
              key={value}
              type="button"
              size="sm"
              className="rounded-[2px]"
              variant={filter === value ? "default" : "outline"}
              onClick={() => setFilter(value)}
            >
              {label}
            </Button>
          ))}
        </AdmissionsFilterBar>
      </div>

      {!configured ? (
        <AdmissionsErrorState description="This page cannot be loaded right now. Try again later or contact your administrator." />
      ) : null}
      {loadError ? (
        <AdmissionsErrorState description={loadError} />
      ) : null}

      <AdmissionsSectionCard description={`${total} interview${total === 1 ? "" : "s"}`}>
        {!configured || loadError ? null : interviews.length === 0 ? (
          <AdmissionsEmptyState
            title="No interviews match this filter"
            description="Try a different filter or schedule interviews from an application."
          />
        ) : (
          <IssmDataTable
            tableId="admissions-interviews"
            mode="server"
            columnSort={false}
            preserveDataOnLoading
            rows={interviews}
            columns={columns}
            getRowKey={(row) => row.id}
            defaultPageSize={50}
            pageSizeOptions={ISSM_DATA_TABLE_PAGE_SIZES}
            serverTotal={total}
            serverPage={page}
            serverPageSize={pageSize}
            emptyMessage="No interviews match this filter"
            onServerQueryChange={(query) => {
              setPage(query.page, query.pageSize);
            }}
            renderRow={(interview) => (
              <>
                <td className="text-[12px] font-semibold">
                  {interview.applicant_name || "Applicant"}
                </td>
                <td className="font-mono text-[11px]">
                  {interview.application_number ?? "—"}
                </td>
                <td className="text-[11px]">{interviewerLabel(interview)}</td>
                <td className="text-[11px]">{interview.round_name ?? "—"}</td>
                <td className="whitespace-nowrap text-[11px]">
                  {formatDate(interview.scheduled_at)}
                </td>
                <td className="whitespace-nowrap text-[11px]">
                  {formatTime(interview.scheduled_at)}
                </td>
                <td>
                  <AdmissionsStatusBadge
                    domain="interview"
                    value={interview.status}
                    tone={toneForInterviewStatus(interview.status)}
                  />
                </td>
                <td>
                  <Button
                    asChild
                    size="sm"
                    className="h-8 rounded-[2px] bg-[var(--issm-brand)] px-3 text-[11px] font-semibold text-white hover:bg-[var(--issm-brand-dark)]"
                  >
                    <Link href={`/admissions/interviews/${interview.id}`}>Open</Link>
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
