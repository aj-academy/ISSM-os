"use client";

import { useState } from "react";
import { AcademicIconAction } from "@/components/academic/academic-icon-action";
import { AcademicsLargeModal } from "@/components/academic/academic-dialog";
import { AssessmentDetails } from "@/components/academic-assessments/assessment-details";
import type {
  StudentAssessmentDetail,
  StudentAssessmentListItem,
} from "@/lib/academic/assessment-student";
import { STUDENT_ASSESSMENTS_PATH } from "@/lib/academic/assessment-student";

/**
 * Student list Actions: open assessment detail in a large modal.
 * Detail routes remain for deep links.
 */
export function StudentAssessmentViewAction({
  item,
  timeZone,
  detail,
}: {
  item: Pick<StudentAssessmentListItem, "id" | "title">;
  timeZone: string | null;
  /** Optional preloaded detail; otherwise opens a lightweight summary modal. */
  detail?: StudentAssessmentDetail | null;
}) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <AcademicIconAction
        label={`View ${item.title}`}
        icon="view"
        data-action="VIEW"
        onClick={() => setOpen(true)}
      />
      {open ? (
        <AcademicsLargeModal title={item.title} onClose={() => setOpen(false)}>
          {detail ? (
            <AssessmentDetails audience="student" assessment={detail} timeZone={timeZone} />
          ) : (
            <div className="space-y-3 text-sm">
              <p className="text-[var(--issm-muted)]">
                Assessment details are available on the full assessment page.
              </p>
              <a
                href={`${STUDENT_ASSESSMENTS_PATH}/${encodeURIComponent(item.id)}`}
                className="font-semibold text-[var(--issm-navy)] underline-offset-2 hover:underline"
              >
                Open assessment page
              </a>
            </div>
          )}
        </AcademicsLargeModal>
      ) : null}
    </>
  );
}
