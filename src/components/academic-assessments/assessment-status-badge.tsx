import { assessmentStatusLabel } from "@/lib/academic/assessment-ui";
import { cn } from "@/lib/utils";
import type { AcademicAssessmentStatus } from "@/types/academic-assessments";

const STATUS_TONE: Record<AcademicAssessmentStatus, string> = {
  DRAFT: "border-[var(--issm-line)] bg-[#f6f8fb] text-[var(--issm-muted)]",
  SCHEDULED: "border-[#c9dcf5] bg-[#eef5fe] text-[#1d4f91]",
  COMPLETED: "border-[#cfe8d6] bg-[#eefaf1] text-[#1f6b3a]",
  CANCELLED: "border-[#f4d4cf] bg-[#fff7f5] text-[#7d2d25]",
};

export function AssessmentStatusBadge({
  status,
  className,
}: {
  status: AcademicAssessmentStatus;
  className?: string;
}) {
  return (
    <span
      data-status={status}
      className={cn(
        "inline-flex h-5 items-center whitespace-nowrap rounded-md border px-1.5 text-[11px] font-semibold",
        STATUS_TONE[status],
        className,
      )}
    >
      {assessmentStatusLabel(status)}
    </span>
  );
}
