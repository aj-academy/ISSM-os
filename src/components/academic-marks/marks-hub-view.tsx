"use client";

import Link from "next/link";
import { AcademicBackLink } from "@/components/academic/academic-back-link";
import { MarksListView } from "@/components/academic-marks/marks-list-view";
import {
  filterMarksByBucket,
  marksBasePathForRole,
  type MarksBucket,
  type MarksEligibleAssessmentRow,
  type MarksWorkspaceRole,
} from "@/lib/academic/marks-ui";
import { cn } from "@/lib/utils";

const BUCKETS: Array<{
  key: MarksBucket;
  title: string;
  description: string;
}> = [
  {
    key: "internal",
    title: "Internal Marks",
    description: "Internal tests, model exams and semester exams for MBA and other non-PGPM classes.",
  },
  {
    key: "pgpm",
    title: "PGPM Marks",
    description: "Marks for PGPM programme students only. MBA students do not appear here.",
  },
  {
    key: "assessment",
    title: "Assessment Marks",
    description: "Assignments, quizzes, practicals and projects tied to completed assessments.",
  },
];

export function MarksHubView({
  role,
  items,
  configured,
  loadError,
  bucket,
}: {
  role: MarksWorkspaceRole;
  items: MarksEligibleAssessmentRow[];
  configured: boolean;
  loadError: string | null;
  bucket?: MarksBucket | null;
}) {
  const basePath = marksBasePathForRole(role);
  const active = bucket && BUCKETS.some((row) => row.key === bucket) ? bucket : null;

  if (active) {
    const filtered = filterMarksByBucket(items, active);
    const meta = BUCKETS.find((row) => row.key === active)!;
    return (
      <div className="space-y-4">
        <AcademicBackLink href={basePath} label="Back to Marks" />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="text-[18px] font-semibold text-[var(--issm-ink)]">{meta.title}</h1>
            <p className="text-[13px] text-[var(--issm-muted)]">{meta.description}</p>
          </div>
        </div>
        <MarksListView role={role} items={filtered} configured={configured} loadError={loadError} />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-[18px] font-semibold text-[var(--issm-ink)]">Marks</h1>
        <p className="text-[13px] text-[var(--issm-muted)]">
          Choose the marks area you need. Workflow stays Draft → Submitted → Locked → Published.
        </p>
      </div>
      <div className="grid gap-3 md:grid-cols-3">
        {BUCKETS.map((row) => {
          const count = filterMarksByBucket(items, row.key).length;
          return (
            <Link
              key={row.key}
              href={`${basePath}?bucket=${row.key}`}
              className={cn(
                "rounded-md border border-[var(--issm-line)] bg-white p-4 transition-colors hover:border-[var(--issm-ink)]",
              )}
            >
              <p className="text-[15px] font-semibold text-[var(--issm-ink)]">{row.title}</p>
              <p className="mt-1 text-[13px] text-[var(--issm-muted)]">{row.description}</p>
              <p className="mt-3 text-[12px] font-medium text-[var(--issm-ink)]">
                {count} completed assessment{count === 1 ? "" : "s"} ready
              </p>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
