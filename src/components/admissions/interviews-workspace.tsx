"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  ADMISSION_INTERVIEW_FINAL_RECOMMENDATION_LABELS,
  ADMISSION_INTERVIEW_STATUS_LABELS,
  type AdmissionInterview,
} from "@/types/admissions";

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
        <div className="flex flex-wrap gap-2">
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
              variant={filter === value ? "default" : "outline"}
              onClick={() => setFilter(value)}
            >
              {label}
            </Button>
          ))}
        </div>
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

      <Card>
        <CardHeader>
          <CardTitle>Interviews</CardTitle>
          <CardDescription>
            {filter === "mine"
              ? "Interviews where you are an assigned panel member."
              : filter === "upcoming"
                ? "Scheduled and in-progress interviews."
                : "All interviews for this institution."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ul className="divide-y divide-[var(--issm-border)] border border-[var(--issm-border)]">
            {interviews.map((interview) => (
              <li
                key={interview.id}
                className="flex flex-wrap items-center justify-between gap-3 p-3 text-sm"
              >
                <div>
                  <p className="font-semibold">
                    {interview.applicant_name || "Applicant"}{" "}
                    <span className="font-mono text-xs text-[var(--issm-muted)]">
                      {interview.application_number}
                    </span>
                  </p>
                  <p className="text-xs uppercase tracking-wide text-[var(--issm-muted)]">
                    {interview.round_name ?? "Round"} ·{" "}
                    {ADMISSION_INTERVIEW_STATUS_LABELS[interview.status]} ·{" "}
                    {formatDateTime(interview.scheduled_at)}
                    {interview.final_recommendation
                      ? ` · ${ADMISSION_INTERVIEW_FINAL_RECOMMENDATION_LABELS[interview.final_recommendation]}`
                      : ""}
                  </p>
                </div>
                <Button asChild variant="outline">
                  <Link href={`/admissions/interviews/${interview.id}`}>Open</Link>
                </Button>
              </li>
            ))}
            {interviews.length === 0 ? (
              <li className="p-4 text-sm text-[var(--issm-muted)]">
                No interviews match this filter.
              </li>
            ) : null}
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
