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
  ADMISSION_INTERVIEW_STATUS_LABELS,
  ADMISSION_INTERVIEW_TYPE_LABELS,
  type AdmissionInterview,
} from "@/types/admissions";
import {
  AdmissionsDataTable,
  AdmissionsEmptyState,
  AdmissionsFilterBar,
  AdmissionsSectionCard,
  AdmissionsStatusBadge,
  toneForInterviewStatus,
} from "@/components/admissions/ui";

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
  configured,
  loadError,
  roleLabel,
}: {
  interviews: AdmissionInterview[];
  filter: "all" | "mine" | "upcoming";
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

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-[var(--issm-muted)]">{roleLabel}</p>
        <AdmissionsFilterBar>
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
          <AdmissionsDataTable>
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
                      label={ADMISSION_INTERVIEW_STATUS_LABELS[interview.status]}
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
