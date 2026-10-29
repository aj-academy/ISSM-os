"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
} from "@/components/ui/card";
import {
  ADMISSION_INTERVIEW_FINAL_RECOMMENDATION_LABELS,
  ADMISSION_INTERVIEW_TYPE_LABELS,
  type AdmissionInterview,
} from "@/types/admissions";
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

export function InterviewsWorkspace({
  interviews,
  filter,
  universities,
  awardingUniversityId = "",
  configured,
  loadError,
  roleLabel,
}: {
  interviews: AdmissionInterview[];
  filter: "all" | "mine" | "upcoming";
  universities?: Array<{ id: string; name: string }>;
  awardingUniversityId?: string;
  configured: boolean;
  loadError?: string;
  roleLabel: string;
}) {
  const router = useRouter();

  const setFilter = (next: "all" | "mine" | "upcoming") => {
    const url = new URL(window.location.href);
    if (next === "all") {
      url.searchParams.delete("filter");
    } else {
      url.searchParams.set("filter", next);
    }
    router.push(`${url.pathname}?${url.searchParams.toString()}`);
  };

  const setUniversity = (value: string) => {
    const url = new URL(window.location.href);
    if (value) url.searchParams.set("awardingUniversityId", value);
    else url.searchParams.delete("awardingUniversityId");
    router.push(`${url.pathname}?${url.searchParams.toString()}`);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-[var(--issm-muted)]">{roleLabel}</p>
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
              variant={filter === value ? "default" : "outline"}
              onClick={() => setFilter(value)}
            >
              {label}
            </Button>
          ))}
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

      <AdmissionsSectionCard
        title="Interviews"
        description={
          filter === "mine"
            ? "Interviews where you are an assigned panel member."
            : filter === "upcoming"
              ? "Scheduled and in-progress interviews."
              : "All interviews for this institution."
        }
      >
        {interviews.length === 0 ? (
          <AdmissionsEmptyState
            title="No interviews match this filter"
            description="Try a different filter or schedule interviews from an application."
          />
        ) : (
          <AdmissionsDataTable
            cards={interviews.map((interview) => (
              <li key={interview.id} className="min-w-0 rounded-lg border border-[var(--issm-line)] bg-white p-3">
                <p className="m-0 text-sm font-semibold">{interview.applicant_name || "Applicant"}</p>
                <p className="m-0 mt-0.5 font-mono text-[11px] text-[var(--issm-muted)]">
                  {interview.application_number ?? "—"}
                </p>
                <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
                  <div>
                    <dt className="text-[10px] font-semibold uppercase text-[var(--issm-muted)]">Round</dt>
                    <dd className="m-0">{interview.round_name ?? "—"}</dd>
                  </div>
                  <div>
                    <dt className="text-[10px] font-semibold uppercase text-[var(--issm-muted)]">Type</dt>
                    <dd className="m-0">
                      {interview.interview_type
                        ? ADMISSION_INTERVIEW_TYPE_LABELS[interview.interview_type]
                        : "—"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[10px] font-semibold uppercase text-[var(--issm-muted)]">When</dt>
                    <dd className="m-0">{formatDateTime(interview.scheduled_at)}</dd>
                  </div>
                  <div>
                    <dt className="text-[10px] font-semibold uppercase text-[var(--issm-muted)]">Score</dt>
                    <dd className="m-0">{interview.final_score ?? "—"}</dd>
                  </div>
                </dl>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <AdmissionsStatusBadge
                    domain="interview"
                    value={interview.status}
                    tone={toneForInterviewStatus(interview.status)}
                  />
                  <span className="text-xs text-[var(--issm-muted)]">
                    {interview.final_recommendation
                      ? ADMISSION_INTERVIEW_FINAL_RECOMMENDATION_LABELS[interview.final_recommendation]
                      : "No recommendation"}
                  </span>
                </div>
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
                <th className="px-2 py-2 font-semibold">Round</th>
                <th className="px-2 py-2 font-semibold">Interview Type</th>
                <th className="px-2 py-2 font-semibold">Date/Time</th>
                <th className="px-2 py-2 font-semibold">Status</th>
                <th className="px-2 py-2 font-semibold">Score</th>
                <th className="px-2 py-2 font-semibold">Recommendation</th>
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
                  <td className="px-2 py-3">{interview.round_name ?? "—"}</td>
                  <td className="px-2 py-3">
                    {interview.interview_type
                      ? ADMISSION_INTERVIEW_TYPE_LABELS[interview.interview_type]
                      : "—"}
                  </td>
                  <td className="px-2 py-3">{formatDateTime(interview.scheduled_at)}</td>
                  <td className="px-2 py-3">
                    <AdmissionsStatusBadge
                      domain="interview"
                      value={interview.status}
                      tone={toneForInterviewStatus(interview.status)}
                    />
                  </td>
                  <td className="px-2 py-3">
                    {interview.final_score ?? "—"}
                  </td>
                  <td className="px-2 py-3">
                    {interview.final_recommendation
                      ? ADMISSION_INTERVIEW_FINAL_RECOMMENDATION_LABELS[
                          interview.final_recommendation
                        ]
                      : "—"}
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
      </AdmissionsSectionCard>
    </div>
  );
}
