import type { ReactNode } from "react";
import { AssessmentStatusBadge } from "@/components/academic-assessments/assessment-status-badge";
import {
  assessmentStudentVisibilityLabel,
  assessmentTypeLabel,
  formatAssessmentMaximumMarks,
  type AssessmentDetail,
} from "@/lib/academic/assessment-ui";
import { formatInstantInTimeZone } from "@/lib/placement/institution-datetime";

function DetailItem({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0 space-y-0.5">
      <dt className="text-[12px] text-[var(--issm-muted)]">{label}</dt>
      <dd className="break-words text-[13px] font-medium text-[var(--issm-ink)]">{children}</dd>
    </div>
  );
}

export function AssessmentDetails({
  assessment,
  timeZone,
}: {
  assessment: AssessmentDetail;
  timeZone: string | null;
}) {
  return (
    <section
      aria-labelledby="assessment-detail-title"
      className="space-y-4 rounded-md border border-[var(--issm-line)] bg-white p-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 space-y-1">
          <h2 id="assessment-detail-title" className="text-[18px] font-semibold text-[var(--issm-ink)]">
            {assessment.title}
          </h2>
          <p className="text-[13px] text-[var(--issm-muted)]">
            {assessmentTypeLabel(assessment.assessmentType)} · {assessment.subjectLabel}
          </p>
        </div>
        <AssessmentStatusBadge status={assessment.status} />
      </div>

      <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <DetailItem label="Type">{assessmentTypeLabel(assessment.assessmentType)}</DetailItem>
        <DetailItem label="Status">
          <AssessmentStatusBadge status={assessment.status} />
        </DetailItem>
        <DetailItem label="Subject">{assessment.subjectLabel}</DetailItem>
        <DetailItem label="Programme">{assessment.programmeLabel}</DetailItem>
        <DetailItem label="Batch">{assessment.batchLabel}</DetailItem>
        <DetailItem label="Semester">{assessment.semesterLabel}</DetailItem>
        <DetailItem label="Section">{assessment.sectionLabel}</DetailItem>
        <DetailItem label="Maximum Marks">
          {formatAssessmentMaximumMarks(assessment.maximumMarks)}
        </DetailItem>
        <DetailItem label="Start">{formatInstantInTimeZone(assessment.startsAt, timeZone)}</DetailItem>
        <DetailItem label="End">{formatInstantInTimeZone(assessment.endsAt, timeZone)}</DetailItem>
        <DetailItem label="Student visibility">{assessmentStudentVisibilityLabel(assessment)}</DetailItem>
        <DetailItem label="Created by">{assessment.createdByLabel ?? "—"}</DetailItem>
        <DetailItem label="Created at">{formatInstantInTimeZone(assessment.createdAt, timeZone)}</DetailItem>
        <DetailItem label="Updated at">{formatInstantInTimeZone(assessment.updatedAt, timeZone)}</DetailItem>
      </dl>

      {assessment.status === "CANCELLED" && assessment.cancellationReason ? (
        <div className="space-y-1 rounded-md border border-[#f4d4cf] bg-[#fff7f5] p-3">
          <p className="text-[12px] font-semibold text-[#7d2d25]">Cancellation reason</p>
          <p className="whitespace-pre-wrap text-[13px] text-[#7d2d25]">{assessment.cancellationReason}</p>
        </div>
      ) : null}

      <div className="space-y-1">
        <p className="text-[12px] font-semibold text-[var(--issm-ink)]">Instructions</p>
        <p className="whitespace-pre-wrap text-[13px] text-[var(--issm-muted)]">
          {assessment.instructions ?? "No instructions provided."}
        </p>
      </div>
    </section>
  );
}
