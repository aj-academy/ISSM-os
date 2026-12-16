"use client";
import { formatDisplayDateTime } from "@/lib/datetime/display-format";

import { useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AcademicBackLink } from "@/components/academic/academic-back-link";
import { MarksFileImportPanel } from "@/components/academic-marks/marks-file-import-panel";
import {
  academicFeedbackMessage,
  useAcademicToast,
} from "@/components/academic/academic-toast";
import { useIssmConfirm } from "@/components/feedback/issm-confirm-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  lockAcademicAssessmentMarksAction,
  publishAcademicAssessmentResultsAction,
  requestAcademicAssessmentMarksCorrectionAction,
  reviewAcademicAssessmentMarksCorrectionAction,
  saveAcademicAssessmentMarksDraftAction,
  submitAcademicAssessmentMarksAction,
} from "@/server/actions/academic-marks";
import type { MarksWorkspaceAssessment } from "@/lib/academic/marks-ui";
import type { MarksCorrectionSummary, MarksRosterEditRow } from "@/lib/academic/marks-ui";
import { ACADEMIC_MARK_ENTRY_STATUSES, type AcademicMarkEntryStatus } from "@/types/academic-marks";
import type { MarksWorkspaceRole } from "@/lib/academic/marks-ui";
import {
  canLockMarks,
  canPublishMarks,
  canRequestMarksCorrection,
  canReviewMarksCorrection,
  canSaveMarksDraft,
  canSubmitMarks,
  markEntryStatusLabel,
  marksBasePathForRole,
  marksFieldEnabled,
  marksListDisplayLabel,
  marksListDisplayStatus,
  marksPublishedLabel,
} from "@/lib/academic/marks-ui";
import { marksWithinMaximum } from "@/lib/validation/academic-marks";

type DraftRow = {
  studentProfileId: string;
  studentName: string;
  registerNumber: string;
  entryStatus: AcademicMarkEntryStatus;
  marksObtained: string;
  remarks: string;
};

function toDraftRows(roster: MarksRosterEditRow[]): DraftRow[] {
  return roster.map((row) => ({
    studentProfileId: row.studentProfileId,
    studentName: row.studentName,
    registerNumber: row.registerNumber,
    entryStatus: row.entryStatus,
    marksObtained: row.marksObtained == null ? "" : String(row.marksObtained),
    remarks: row.remarks ?? "",
  }));
}

export function MarksWorkspaceView({
  role,
  assessment,
  roster,
  materialized,
  corrections,
  embedded = false,
}: {
  role: MarksWorkspaceRole;
  assessment: MarksWorkspaceAssessment;
  roster: MarksRosterEditRow[];
  materialized: boolean;
  corrections: MarksCorrectionSummary[];
  /** Hide back link when rendered inside an Actions modal. */
  embedded?: boolean;
}) {
  const router = useRouter();
  const toast = useAcademicToast();
  const { confirm } = useIssmConfirm();
  const basePath = marksBasePathForRole(role);
  const [rows, setRows] = useState(() => toDraftRows(roster));
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [correctionReason, setCorrectionReason] = useState("");
  const [reviewNote, setReviewNote] = useState("");
  const [pending, startTransition] = useTransition();
  const gate = useRef(false);

  const display = marksListDisplayStatus(assessment.marksStatus);
  const editable = canSaveMarksDraft(assessment.marksStatus);
  const pendingCorrection = corrections.find((c) => c.status === "PENDING") ?? null;
  const notEvaluatedCount = rows.filter((r) => r.entryStatus === "NOT_EVALUATED").length;

  const clientIssues = useMemo(() => {
    const issues: string[] = [];
    for (const row of rows) {
      if (row.entryStatus === "PRESENT") {
        const value = Number(row.marksObtained);
        if (!Number.isFinite(value)) {
          issues.push(`${row.registerNumber}: enter marks.`);
          continue;
        }
        if (!marksWithinMaximum(value, assessment.maximumMarks)) {
          issues.push(`${row.registerNumber}: marks exceed maximum (${assessment.maximumMarks}).`);
        }
        if (Math.abs(Math.round(value * 100) - value * 100) >= 1e-6) {
          issues.push(`${row.registerNumber}: at most 2 decimal places.`);
        }
      } else if (row.marksObtained.trim() !== "") {
        issues.push(`${row.registerNumber}: clear marks for ${markEntryStatusLabel(row.entryStatus)}.`);
      }
    }
    return issues;
  }, [rows, assessment.maximumMarks]);

  function updateRow(studentProfileId: string, patch: Partial<DraftRow>) {
    setRows((prev) =>
      prev.map((row) => {
        if (row.studentProfileId !== studentProfileId) return row;
        const next = { ...row, ...patch };
        if (patch.entryStatus && patch.entryStatus !== "PRESENT") {
          next.marksObtained = "";
        }
        return next;
      }),
    );
  }

  function run(
    label: string,
    work: () => Promise<{ ok: boolean; message?: string }>,
    nextHint?: string,
  ) {
    setError(null);
    setMessage(null);
    startTransition(async () => {
      const result = await work();
      if (!result.ok) {
        const msg = academicFeedbackMessage(
          result.message,
          "Unable to save marks. Please try again.",
        );
        setError(msg);
        toast.error(msg);
        return;
      }
      const success =
        label.toLowerCase().includes("publish")
          ? "Results published successfully."
          : label.toLowerCase().includes("submit")
            ? "Marks updated successfully."
            : label.toLowerCase().includes("draft") || label.toLowerCase().includes("save")
              ? "Marks saved successfully."
              : nextHint
                ? `${label} succeeded. ${nextHint}`
                : `${label} succeeded.`;
      setMessage(success);
      toast.success(success);
      router.refresh();
    });
  }

  async function confirmedRun(
    action: "SAVE" | "UPDATE",
    label: string,
    work: () => Promise<{ ok: boolean; message?: string }>,
    nextHint?: string,
  ) {
    if (gate.current || pending) return;
    gate.current = true;
    try {
      const accepted = await confirm({ action });
      if (!accepted) return;
      run(label, work, nextHint);
    } finally {
      gate.current = false;
    }
  }

  async function saveDraft() {
    if (clientIssues.length > 0) {
      setError(clientIssues[0] ?? "Fix validation issues before saving.");
      return;
    }
    await confirmedRun("SAVE", "Save draft", async () => {
      const result = await saveAcademicAssessmentMarksDraftAction({
        assessmentId: assessment.id,
        entries: rows.map((row) => ({
          studentProfileId: row.studentProfileId,
          entryStatus: row.entryStatus,
          marksObtained: row.entryStatus === "PRESENT" ? Number(row.marksObtained) : null,
          remarks: row.remarks.trim() || null,
        })),
      });
      return result.ok ? { ok: true } : { ok: false, message: result.message };
    });
  }

  async function submit() {
    if (notEvaluatedCount > 0) {
      setError(`${notEvaluatedCount} student(s) still marked Not evaluated.`);
      return;
    }
    const ok = await confirm({
      action: "UPDATE",
      title: "Submit marks?",
      message: "Are you sure you want to update this information?",
      consequence: "Editing will be blocked until review or correction.",
      confirmLabel: "Submit",
    });
    if (!ok) return;
    run(
      "Submit",
      async () => {
        const result = await submitAcademicAssessmentMarksAction({ assessmentId: assessment.id });
        return result.ok ? { ok: true } : { ok: false, message: result.message };
      },
      "Status is now Submitted. A coordinator or admin can review and lock.",
    );
  }

  function applyImportRows(
    imported: Array<{
      studentProfileId: string;
      entryStatus: AcademicMarkEntryStatus;
      marksObtained: number | null;
      remarks: string | null;
    }>,
  ) {
    const byId = new Map(imported.map((row) => [row.studentProfileId, row]));
    setRows((prev) =>
      prev.map((row) => {
        const next = byId.get(row.studentProfileId);
        if (!next) return row;
        return {
          ...row,
          entryStatus: next.entryStatus,
          marksObtained:
            next.entryStatus === "PRESENT" && next.marksObtained != null
              ? String(next.marksObtained)
              : "",
          remarks: next.remarks ?? "",
        };
      }),
    );
    setMessage("Import loaded into the grid. Review, then Save draft and Submit.");
    setError(null);
  }

  return (
    <div className="space-y-4">
      {embedded ? null : <AcademicBackLink href={basePath} label="Back to Marks" />}

      {role === "FACULTY" && editable ? (
        <MarksFileImportPanel
          assessmentId={assessment.id}
          assessmentTitle={assessment.title}
          maximumMarks={assessment.maximumMarks}
          students={rows.map((row) => ({
            studentProfileId: row.studentProfileId,
            registerNumber: row.registerNumber,
            studentName: row.studentName,
          }))}
          disabled={pending}
          onApply={applyImportRows}
        />
      ) : null}
      {role === "FACULTY" && !editable ? (
        <p
          className="rounded-md border border-[var(--issm-line)] bg-white px-3 py-2 text-[12px] text-[var(--issm-muted)]"
          data-marks-import-panel="locked"
        >
          Excel/CSV import is available while marks are in Draft. Current status is locked for
          import; use correction workflow if changes are required.
        </p>
      ) : null}

      <div className="rounded-md border border-[var(--issm-line)] bg-white px-3 py-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-[16px] font-semibold text-[var(--issm-ink)]">{assessment.title}</h2>
            <p className="mt-1 text-[13px] text-[var(--issm-muted)]">
              {assessment.subjectLabel} · Section {assessment.sectionLabel} · Maximum marks{" "}
              <strong className="text-[var(--issm-ink)]">{assessment.maximumMarks}</strong>
            </p>
            <p className="mt-1 text-[12px] text-[var(--issm-muted)]">
              Marks status: {marksListDisplayLabel(display)} ·{" "}
              {marksPublishedLabel(assessment.resultsPublishedAt)}
              {assessment.resultsPublishedAt
                ? ` (${formatDisplayDateTime(assessment.resultsPublishedAt)})`
                : ""}
              {materialized ? " · Roster materialized" : " · Dynamic roster (first save creates snapshot)"}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {editable ? (
              <Button type="button" size="compact" disabled={pending} onClick={saveDraft}>
                Save draft
              </Button>
            ) : null}
            {canSubmitMarks(assessment.marksStatus) ? (
              <Button type="button" size="compact" variant="outline" disabled={pending} onClick={submit}>
                Submit
              </Button>
            ) : null}
            {canLockMarks(role, assessment.marksStatus) ? (
              <Button
                type="button"
                size="compact"
                variant="outline"
                disabled={pending}
                onClick={() =>
                  void confirmedRun(
                    "UPDATE",
                    "Lock",
                    async () => {
                      const result = await lockAcademicAssessmentMarksAction({
                        assessmentId: assessment.id,
                      });
                      return result.ok ? { ok: true } : { ok: false, message: result.message };
                    },
                    role === "ACADEMIC_ADMIN"
                      ? "Next: Publish results when ready for students."
                      : "Marks are locked. Admin can publish results.",
                  )
                }
              >
                Lock
              </Button>
            ) : null}
            {canPublishMarks(role, assessment.marksStatus) ? (
              <Button
                type="button"
                size="compact"
                disabled={pending}
                onClick={() =>
                  void confirmedRun(
                    "UPDATE",
                    "Publish",
                    async () => {
                      const result = await publishAcademicAssessmentResultsAction({
                        assessmentId: assessment.id,
                      });
                      return result.ok ? { ok: true } : { ok: false, message: result.message };
                    },
                    "Students can now see these results.",
                  )
                }
              >
                Publish results
              </Button>
            ) : null}
          </div>
        </div>
        <p className="mt-2 text-[12px] text-[var(--issm-muted)]" data-marks-workflow="hint">
          Workflow: Draft → Submitted → Locked → Published.
          {display === "NOT_STARTED" || display === "DRAFT"
            ? " Next: save draft, then submit when every student is evaluated."
            : display === "SUBMITTED"
              ? role === "FACULTY"
                ? " Waiting for coordinator/admin lock."
                : " Next: review and lock."
              : display === "LOCKED" && !assessment.resultsPublishedAt
                ? role === "ACADEMIC_ADMIN"
                  ? " Next: publish results."
                  : " Waiting for admin publish."
                : assessment.resultsPublishedAt
                  ? " Results are published."
                  : ""}
        </p>
        {notEvaluatedCount > 0 && assessment.marksStatus === "DRAFT" ? (
          <p className="mt-2 text-[12px] text-amber-800" data-unevaluated-count={notEvaluatedCount}>
            {notEvaluatedCount} student(s) still Not evaluated. Submit requires every row to be
            Present, Absent, or Withheld.
          </p>
        ) : null}
        {error ? (
          <p role="alert" className="mt-2 text-[13px] text-destructive">
            {error}
          </p>
        ) : null}
        {message ? (
          <p role="status" data-success-state="marks" className="mt-2 text-[13px] text-[var(--issm-brand-dark)]">
            {message}
          </p>
        ) : null}
      </div>

      <div className="issm-table-scroll rounded-md border border-[var(--issm-line)] bg-white">
        <table className="min-w-[880px] w-full border-collapse text-left text-[13px]">
          <thead className="sticky top-0 bg-[#f7f8fb] text-[12px] uppercase tracking-wide text-[var(--issm-muted)]">
            <tr>
              <th className="px-3 py-2 font-semibold">Student</th>
              <th className="px-3 py-2 font-semibold">Register / ID</th>
              <th className="px-3 py-2 font-semibold">Status</th>
              <th className="px-3 py-2 font-semibold">Marks</th>
              <th className="px-3 py-2 font-semibold">Remarks</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const marksEnabled = editable && marksFieldEnabled(row.entryStatus);
              return (
                <tr key={row.studentProfileId} className="border-t border-[var(--issm-line)]">
                  <td className="px-3 py-2 font-medium">{row.studentName}</td>
                  <td className="px-3 py-2 whitespace-nowrap">{row.registerNumber}</td>
                  <td className="px-3 py-2">
                    <label className="sr-only" htmlFor={`status-${row.studentProfileId}`}>
                      Entry status for {row.studentName}
                    </label>
                    <select
                      id={`status-${row.studentProfileId}`}
                      className="h-9 w-full min-w-[140px] rounded-md border border-input bg-white px-2 text-[13px]"
                      disabled={!editable || pending}
                      value={row.entryStatus}
                      onChange={(event) =>
                        updateRow(row.studentProfileId, {
                          entryStatus: event.target.value as AcademicMarkEntryStatus,
                        })
                      }
                    >
                      {ACADEMIC_MARK_ENTRY_STATUSES.map((status) => (
                        <option key={status} value={status}>
                          {markEntryStatusLabel(status)}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="px-3 py-2">
                    <label className="sr-only" htmlFor={`marks-${row.studentProfileId}`}>
                      Marks for {row.studentName}
                    </label>
                    <Input
                      id={`marks-${row.studentProfileId}`}
                      type="number"
                      inputMode="decimal"
                      step="0.01"
                      min={0}
                      max={assessment.maximumMarks}
                      className="h-9"
                      disabled={!marksEnabled || pending}
                      value={row.marksObtained}
                      onChange={(event) =>
                        updateRow(row.studentProfileId, { marksObtained: event.target.value })
                      }
                    />
                  </td>
                  <td className="px-3 py-2">
                    <label className="sr-only" htmlFor={`remarks-${row.studentProfileId}`}>
                      Remarks for {row.studentName}
                    </label>
                    <Input
                      id={`remarks-${row.studentProfileId}`}
                      className="h-9"
                      disabled={!editable || pending}
                      value={row.remarks}
                      onChange={(event) =>
                        updateRow(row.studentProfileId, { remarks: event.target.value })
                      }
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {canRequestMarksCorrection(assessment.marksStatus, Boolean(pendingCorrection)) ? (
        <div className="rounded-md border border-[var(--issm-line)] bg-white px-3 py-3 space-y-2">
          <h3 className="text-[14px] font-semibold">Request correction</h3>
          <label className="block text-[12px] font-semibold text-[var(--issm-muted)]" htmlFor="correction-reason">
            Reason
          </label>
          <Input
            id="correction-reason"
            value={correctionReason}
            onChange={(event) => setCorrectionReason(event.target.value)}
            disabled={pending}
          />
          <Button
            type="button"
            size="compact"
            variant="outline"
            disabled={pending || correctionReason.trim().length < 3}
            onClick={() =>
              void confirmedRun("UPDATE", "Correction request", async () => {
                const result = await requestAcademicAssessmentMarksCorrectionAction({
                  assessmentId: assessment.id,
                  reason: correctionReason,
                });
                if (result.ok) setCorrectionReason("");
                return result.ok ? { ok: true } : { ok: false, message: result.message };
              })
            }
          >
            Request correction
          </Button>
        </div>
      ) : null}

      {canReviewMarksCorrection(role, Boolean(pendingCorrection)) && pendingCorrection ? (
        <div className="rounded-md border border-[var(--issm-line)] bg-white px-3 py-3 space-y-2">
          <h3 className="text-[14px] font-semibold">Review correction request</h3>
          <p className="text-[13px] text-[var(--issm-muted)]">{pendingCorrection.reason}</p>
          <label className="block text-[12px] font-semibold text-[var(--issm-muted)]" htmlFor="review-note">
            Review note (optional)
          </label>
          <Input
            id="review-note"
            value={reviewNote}
            onChange={(event) => setReviewNote(event.target.value)}
            disabled={pending}
          />
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="compact"
              disabled={pending}
              onClick={() =>
                void confirmedRun("UPDATE", "Approve correction", async () => {
                  const result = await reviewAcademicAssessmentMarksCorrectionAction({
                    requestId: pendingCorrection.id,
                    decision: "APPROVE",
                    reviewNote: reviewNote || null,
                  });
                  return result.ok ? { ok: true } : { ok: false, message: result.message };
                })
              }
            >
              Approve
            </Button>
            <Button
              type="button"
              size="compact"
              variant="outline"
              disabled={pending}
              onClick={() =>
                void confirmedRun("UPDATE", "Reject correction", async () => {
                  const result = await reviewAcademicAssessmentMarksCorrectionAction({
                    requestId: pendingCorrection.id,
                    decision: "REJECT",
                    reviewNote: reviewNote || null,
                  });
                  return result.ok ? { ok: true } : { ok: false, message: result.message };
                })
              }
            >
              Reject
            </Button>
          </div>
        </div>
      ) : null}

      {corrections.length > 0 ? (
        <div className="rounded-md border border-[var(--issm-line)] bg-white px-3 py-3">
          <h3 className="text-[14px] font-semibold">Correction history</h3>
          <ul className="mt-2 space-y-1 text-[13px]">
            {corrections.map((item) => (
              <li key={item.id}>
                <span data-correction-status={item.status}>{item.status}</span> — {item.reason}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
