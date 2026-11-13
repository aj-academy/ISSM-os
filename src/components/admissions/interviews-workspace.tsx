"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
} from "@/components/ui/card";
import { type AdmissionInterview } from "@/types/admissions";
import {
  AdmissionsDataTable,
  AdmissionsEmptyState,
  AdmissionsField,
  AdmissionsFilterBar,
  AdmissionsSectionCard,
  AdmissionsStatusBadge,
  admissionsControlClassName,
  toneForInterviewStatus,
} from "@/components/admissions/ui";
import { OPERATIONAL_QUEUE_UNIVERSITY_UNSET } from "@/lib/admissions/operational-queue";

function formatDate(value: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function formatTime(value: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleTimeString(undefined, {
    hour: "2-digit",
    minute: "2-digit",
  });
}

function interviewerLabel(interview: AdmissionInterview) {
  const names = interview.interviewer_names?.filter(Boolean) ?? [];
  if (names.length === 0) return "—";
  if (names.length === 1) return names[0];
  if (names.length === 2) return names.join(", ");
  return `${names[0]} +${names.length - 1}`;
}

export function InterviewsWorkspace({
  interviews,
  total = interviews.length,
  page = 1,
  pageSize = 50,
  filter,
  universities,
  awardingUniversityId = "",
  configured,
  loadError,
  roleLabel,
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
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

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

  const setPage = (next: number) => {
    const url = new URL(window.location.href);
    if (next <= 1) url.searchParams.delete("page");
    else url.searchParams.set("page", String(next));
    router.push(`${url.pathname}?${url.searchParams.toString()}`);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-[var(--issm-muted)]">{roleLabel}</p>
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
          <div
            className="inline-flex w-full min-w-0 rounded-lg border border-[var(--issm-line)] bg-[var(--issm-bg)]/60 p-0.5 sm:w-auto"
            role="tablist"
            aria-label="Interview filters"
          >
            {(
              [
                ["all", "All"],
                ["mine", "Mine"],
                ["upcoming", "Upcoming"],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                role="tab"
                aria-selected={filter === value}
                className={`min-h-9 flex-1 rounded-md px-3 text-xs font-semibold transition sm:flex-none ${
                  filter === value
                    ? "bg-[var(--issm-navy)] text-white shadow-sm"
                    : "text-[var(--issm-muted)] hover:text-[var(--issm-ink)]"
                }`}
                onClick={() => setFilter(value)}
              >
                {label}
              </button>
            ))}
          </div>
        </AdmissionsFilterBar>
      </div>

      {!configured ? (
        <Card>
          <CardContent className="py-6 text-sm text-[var(--issm-muted)]">
            Database is not configured.
          </CardContent>
        </Card>
      ) : null}

      {loadError ? (
        <p className="text-sm text-red-700" role="alert">
          {loadError}
        </p>
      ) : null}

      <AdmissionsSectionCard title="Interviews">
        {interviews.length === 0 ? (
          <AdmissionsEmptyState
            title="No interviews match this filter"
            description="Try a different filter or schedule interviews from an application."
          />
        ) : (
          <AdmissionsDataTable
            cards={interviews.map((interview) => (
              <li
                key={interview.id}
                className="min-w-0 rounded-xl border border-[var(--issm-line)] bg-[var(--issm-surface)] p-3.5 shadow-[var(--issm-shadow-soft)]"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="m-0 truncate text-[15px] font-bold leading-tight text-[var(--issm-ink)]">
                      {interview.applicant_name || "Applicant"}
                    </p>
                    <p className="m-0 mt-1 font-mono text-[10px] tracking-wide text-[var(--issm-muted)]">
                      {interview.application_number ?? "—"}
                    </p>
                  </div>
                  <AdmissionsStatusBadge
                    domain="interview"
                    value={interview.status}
                    tone={toneForInterviewStatus(interview.status)}
                  />
                </div>
                <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 text-xs">
                  <div className="min-w-0">
                    <dt className="text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
                      Interviewer
                    </dt>
                    <dd className="m-0 mt-0.5 truncate font-medium text-[var(--issm-ink)]">
                      {interviewerLabel(interview)}
                    </dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
                      Round
                    </dt>
                    <dd className="m-0 mt-0.5 truncate font-medium text-[var(--issm-ink)]">
                      {interview.round_name ?? "—"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
                      Date
                    </dt>
                    <dd className="m-0 mt-0.5 font-medium text-[var(--issm-ink)]">
                      {formatDate(interview.scheduled_at)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
                      Time
                    </dt>
                    <dd className="m-0 mt-0.5 font-medium text-[var(--issm-ink)]">
                      {formatTime(interview.scheduled_at)}
                    </dd>
                  </div>
                </dl>
                <Button asChild size="sm" variant="outline" className="mt-3 h-11">
                  <Link href={`/admissions/interviews/${interview.id}`}>Open</Link>
                </Button>
              </li>
            ))}
          >
            <thead className="border-b border-[var(--issm-line)] text-[11px] uppercase tracking-wide text-[var(--issm-muted)]">
              <tr>
                <th className="px-2 py-2 font-semibold">Applicant</th>
                <th className="px-2 py-2 font-semibold">Application No.</th>
                <th className="px-2 py-2 font-semibold">Interviewer</th>
                <th className="px-2 py-2 font-semibold">Round</th>
                <th className="px-2 py-2 font-semibold">Date</th>
                <th className="px-2 py-2 font-semibold">Time</th>
                <th className="px-2 py-2 font-semibold">Status</th>
                <th className="px-2 py-2 font-semibold">Action</th>
              </tr>
            </thead>
            <tbody>
              {interviews.map((interview) => (
                <tr key={interview.id} className="border-b border-[var(--issm-line)]">
                  <td className="px-2 py-3 font-semibold">
                    {interview.applicant_name || "Applicant"}
                  </td>
                  <td className="px-2 py-3 font-mono text-xs">
                    {interview.application_number ?? "—"}
                  </td>
                  <td className="px-2 py-3">{interviewerLabel(interview)}</td>
                  <td className="px-2 py-3">{interview.round_name ?? "—"}</td>
                  <td className="px-2 py-3">{formatDate(interview.scheduled_at)}</td>
                  <td className="px-2 py-3">{formatTime(interview.scheduled_at)}</td>
                  <td className="px-2 py-3">
                    <AdmissionsStatusBadge
                      domain="interview"
                      value={interview.status}
                      tone={toneForInterviewStatus(interview.status)}
                    />
                  </td>
                  <td className="px-2 py-3">
                    <Button asChild size="sm" variant="outline">
                      <Link href={`/admissions/interviews/${interview.id}`}>Open</Link>
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </AdmissionsDataTable>
        )}
        {total > pageSize ? (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm text-[var(--issm-muted)]">
            <p className="m-0">
              Showing {(page - 1) * pageSize + (interviews.length ? 1 : 0)}–
              {(page - 1) * pageSize + interviews.length} of {total}
            </p>
            <div className="flex gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={page <= 1}
                onClick={() => setPage(page - 1)}
              >
                Previous
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={page >= totalPages}
                onClick={() => setPage(page + 1)}
              >
                Next
              </Button>
            </div>
          </div>
        ) : null}
      </AdmissionsSectionCard>
    </div>
  );
}
