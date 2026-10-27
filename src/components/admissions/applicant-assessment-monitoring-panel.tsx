"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { AdmissionsSectionCard, AdmissionsStatusBadge } from "@/components/admissions/ui";
import { AssessmentMonitoringModal } from "@/components/admissions/assessment-monitoring-modal";
import type { AssessmentMonitoringSummaryCard } from "@/lib/admissions/assessment-monitoring";
import { listApplicantMonitoringSummariesAction } from "@/server/actions/admissions-assessment-monitoring";

export function ApplicantAssessmentMonitoringPanel({ applicantId }: { applicantId: string }) {
  const [pending, startTransition] = useTransition();
  const [summaries, setSummaries] = useState<AssessmentMonitoringSummaryCard[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [activeAttemptId, setActiveAttemptId] = useState<string | null>(null);

  useEffect(() => {
    startTransition(async () => {
      const result = await listApplicantMonitoringSummariesAction(applicantId);
      if (!result.ok || !("summaries" in result)) {
        setError(result.ok ? "Assessments could not be loaded." : result.message);
        return;
      }
      setSummaries(result.summaries);
    });
  }, [applicantId]);

  return (
    <AdmissionsSectionCard
      title="Assessments and monitoring"
      description="Open the attempt review or a monitoring summary without exposing webcam stills to unauthorized roles."
    >
      {pending && summaries.length === 0 ? (
        <p className="text-sm text-[var(--issm-muted)]">Loading assessments…</p>
      ) : null}
      {error ? (
        <p className="text-sm text-red-700" role="alert">
          {error}
        </p>
      ) : null}
      {summaries.length === 0 && !pending ? (
        <p className="text-sm text-[var(--issm-muted)]">No assessment attempts for this applicant.</p>
      ) : (
        <ul className="space-y-3">
          {summaries.map((row) => (
            <li
              key={row.attemptId}
              className="rounded border border-[var(--issm-border)] p-3 text-sm"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="font-semibold">{row.testTitle}</p>
                  <p className="text-xs text-[var(--issm-muted)]">
                    {row.applicationNumber ?? "Application"} · {row.attemptStatus}
                  </p>
                  {row.officialResultVisible ? (
                    <p className="mt-1">Official result: <strong>{row.officialResult}</strong></p>
                  ) : (
                    <p className="mt-1 text-[var(--issm-muted)]">Official result not shown.</p>
                  )}
                  <div className="mt-2 flex flex-wrap gap-2">
                    <AdmissionsStatusBadge label={`Events ${row.eventCount}`} />
                    <AdmissionsStatusBadge label={`Warnings ${row.warningCount}`} />
                    <AdmissionsStatusBadge label={`Consent ${row.consentStatus}`} />
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button asChild size="sm" variant="outline">
                    <Link href={`/admissions/assessments/attempts/${row.attemptId}`}>
                      View Assessment
                    </Link>
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setActiveAttemptId(row.attemptId)}
                  >
                    Monitoring Summary
                  </Button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
      <AssessmentMonitoringModal
        attemptId={activeAttemptId}
        open={activeAttemptId != null}
        onClose={() => setActiveAttemptId(null)}
        mode="summary"
      />
    </AdmissionsSectionCard>
  );
}
