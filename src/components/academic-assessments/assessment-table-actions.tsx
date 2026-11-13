"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  AcademicIconAction,
  AcademicIconActions,
  type AcademicActionIcon,
} from "@/components/academic/academic-icon-action";
import { AcademicsLargeModal } from "@/components/academic/academic-dialog";
import { AcademicConfirmDialog } from "@/components/academic/academic-confirm-dialog";
import { AssessmentActions } from "@/components/academic-assessments/assessment-actions";
import { AssessmentDetails } from "@/components/academic-assessments/assessment-details";
import {
  ASSESSMENT_ACTION_LABELS,
  type AssessmentDialogAction,
  type AssessmentListItem,
  type AssessmentRowAction,
  type AssessmentWorkspaceRole,
} from "@/lib/academic/assessment-ui";
import { createRecordRequestGate } from "@/lib/academic/record-request";
import { loadAssessmentDetailModalAction } from "@/server/actions/academic-action-modals";
import {
  cancelAcademicAssessmentAction,
  completeAcademicAssessmentAction,
  rescheduleAcademicAssessmentAction,
  scheduleAcademicAssessmentAction,
} from "@/server/actions/academic-assessments";

const ASSESSMENT_ACTION_ICONS: Record<AssessmentRowAction, AcademicActionIcon> = {
  VIEW: "view",
  UPDATE_DRAFT: "edit",
  SCHEDULE: "publish",
  RESCHEDULE: "edit",
  COMPLETE: "submit",
  CANCEL: "archive",
};

function dialogTitle(action: AssessmentDialogAction | "VIEW" | "UPDATE_DRAFT", title: string) {
  if (action === "VIEW") return title;
  if (action === "UPDATE_DRAFT") return `Edit ${title}`;
  return `${ASSESSMENT_ACTION_LABELS[action]} ${title}`;
}

export function AssessmentTableRowActions({
  item,
  basePath,
  role,
  timeZone,
  rowActions,
}: {
  item: AssessmentListItem;
  basePath: string;
  role: AssessmentWorkspaceRole;
  timeZone: string | null;
  rowActions: AssessmentRowAction[];
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const requests = useRef(createRecordRequestGate());
  const [panel, setPanel] = useState<"VIEW" | "UPDATE_DRAFT" | AssessmentDialogAction | null>(null);
  const [confirmAction, setConfirmAction] = useState<"SCHEDULE" | "COMPLETE" | null>(null);
  const [detail, setDetail] = useState<Awaited<ReturnType<typeof loadAssessmentDetailModalAction>> | null>(
    null,
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function openPanel(next: "VIEW" | "UPDATE_DRAFT" | AssessmentDialogAction) {
    const token = requests.current.begin();
    setPanel(next);
    setLoading(true);
    setError(null);
    void loadAssessmentDetailModalAction(item.id).then((result) => {
      if (!requests.current.isCurrent(token)) return;
      setDetail(result);
      setLoading(false);
      if (!result.ok) setError(result.message);
    });
  }

  function onAction(action: AssessmentRowAction) {
    if (action === "VIEW" || action === "UPDATE_DRAFT") {
      openPanel(action);
      return;
    }
    if (action === "SCHEDULE" || action === "COMPLETE") {
      setConfirmAction(action);
      return;
    }
    if (action === "RESCHEDULE" || action === "CANCEL") {
      openPanel(action);
    }
  }

  function closePanel() {
    requests.current.begin();
    setPanel(null);
    setDetail(null);
    setError(null);
  }

  async function runSimpleConfirm(action: "SCHEDULE" | "COMPLETE") {
    startTransition(async () => {
      const result =
        action === "SCHEDULE"
          ? await scheduleAcademicAssessmentAction({ id: item.id })
          : await completeAcademicAssessmentAction({ id: item.id });
      setConfirmAction(null);
      if (result.ok) router.refresh();
      else setError(result.message);
    });
  }

  return (
    <>
      <AcademicIconActions className="flex-wrap">
        {rowActions.map((action) => (
          <AcademicIconAction
            key={action}
            label={`${ASSESSMENT_ACTION_LABELS[action]} ${item.title}`}
            icon={ASSESSMENT_ACTION_ICONS[action]}
            data-action={action}
            data-record-id={item.id}
            variant={action === "VIEW" ? "outline" : "ghost"}
            className={action === "CANCEL" ? "text-destructive hover:text-destructive" : undefined}
            disabled={pending}
            onClick={() => onAction(action)}
          />
        ))}
      </AcademicIconActions>

      {panel ? (
        <AcademicsLargeModal
          title={dialogTitle(panel, item.title)}
          subtitle={`${item.subjectLabel} · ${item.sectionLabel}`}
          onClose={closePanel}
          loading={loading}
          error={error}
          onRetry={() => openPanel(panel)}
        >
          {detail?.ok ? (
            <div className="space-y-4">
              <AssessmentDetails assessment={detail.data.assessment} timeZone={timeZone} />
              <AssessmentActions
                assessment={detail.data.assessment}
                role={role}
                basePath={basePath}
                timeZone={timeZone}
                initialDialog={
                  panel === "VIEW" || panel === "UPDATE_DRAFT" ? null : panel
                }
                suppressUrlSync
                handlers={{
                  schedule: (input) => scheduleAcademicAssessmentAction(input),
                  complete: (input) => completeAcademicAssessmentAction(input),
                  cancel: (input) => cancelAcademicAssessmentAction(input),
                  reschedule: (input) => rescheduleAcademicAssessmentAction(input),
                }}
              />
            </div>
          ) : null}
        </AcademicsLargeModal>
      ) : null}

      {confirmAction ? (
        <AcademicConfirmDialog
          title={`${ASSESSMENT_ACTION_LABELS[confirmAction]} assessment?`}
          message={`Confirm ${ASSESSMENT_ACTION_LABELS[confirmAction].toLowerCase()} for “${item.title}”.`}
          confirmLabel={ASSESSMENT_ACTION_LABELS[confirmAction]}
          pending={pending}
          onClose={() => setConfirmAction(null)}
          onConfirm={() => runSimpleConfirm(confirmAction)}
        />
      ) : null}
    </>
  );
}
