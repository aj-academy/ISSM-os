"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { formatDisplayDateTime } from "@/lib/datetime/display-format";
import type { FacultyInterviewDossier } from "@/server/services/admissions/faculty-interview-portal";
import {
  saveFacultyInterviewDraftAction,
  submitFacultyInterviewEvaluationAction,
} from "@/server/actions/faculty-interviews";

export function FacultyInterviewEvaluationWorkspace({
  dossier,
}: {
  dossier: FacultyInterviewDossier;
}) {
  const isSubmitted = dossier.evaluation?.status === "SUBMITTED";
  const [recommendation, setRecommendation] = useState<"RECOMMEND" | "HOLD" | "NOT_RECOMMEND" | "">(
    dossier.evaluation?.recommendation ?? "",
  );
  const [remarks, setRemarks] = useState(dossier.evaluation?.remarks ?? "");
  const [scores, setScores] = useState<Record<string, { score: string; remarks: string }>>(() => {
    const map: Record<string, { score: string; remarks: string }> = {};
    for (const c of dossier.criteria) {
      const existing = dossier.evaluation?.scores.find((s) => s.criterionId === c.id);
      map[c.id] = {
        score: existing ? String(existing.score) : "",
        remarks: existing?.remarks ?? "",
      };
    }
    return map;
  });

  const [draftState, setDraftState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const mountedRef = useRef(false);

  const buildScorePayload = () =>
    dossier.criteria
      .map((c) => {
        const entry = scores[c.id];
        const parsed = entry?.score !== "" ? Number(entry?.score) : NaN;
        if (!Number.isFinite(parsed)) return null;
        return {
          criterionId: c.id,
          score: Math.max(0, Math.min(c.maximumScore, parsed)),
          remarks: entry?.remarks || null,
        };
      })
      .filter((row): row is NonNullable<typeof row> => row !== null);

  // Automatic debounced draft saving (target < 1s)
  useEffect(() => {
    if (!mountedRef.current) {
      mountedRef.current = true;
      return;
    }
    if (isSubmitted) return;
    const timer = setTimeout(() => {
      setDraftState("saving");
      void saveFacultyInterviewDraftAction({
        interviewId: dossier.interview.id,
        recommendation: recommendation || null,
        remarks,
        scores: buildScorePayload(),
      }).then((res) => {
        if (res.ok) {
          setDraftState("saved");
        } else {
          setDraftState("error");
        }
      });
    }, 800);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recommendation, remarks, scores, isSubmitted]);

  const handleManualDraftSave = async () => {
    setError(null);
    setMessage(null);
    setDraftState("saving");
    const res = await saveFacultyInterviewDraftAction({
      interviewId: dossier.interview.id,
      recommendation: recommendation || null,
      remarks,
      scores: buildScorePayload(),
    });
    if (!res.ok) {
      setDraftState("error");
      setError(res.message);
      return;
    }
    setDraftState("saved");
    setMessage("Draft saved.");
  };

  const handleSubmit = async () => {
    setError(null);
    setMessage(null);
    if (!recommendation) {
      setError("Select a recommendation before final submission.");
      return;
    }
    setSubmitting(true);
    const res = await submitFacultyInterviewEvaluationAction({
      interviewId: dossier.interview.id,
      applicationId: dossier.applicant.applicationId,
      recommendation,
      remarks,
      scores: buildScorePayload(),
    });
    setSubmitting(false);
    if (!res.ok) {
      setError(res.message);
      return;
    }
    setMessage(res.message);
  };

  return (
    <div className="space-y-6">
      <div className="grid gap-4 md:grid-cols-2">
        <div className="rounded-lg border bg-card p-4 space-y-2">
          <h2 className="text-sm font-semibold">Applicant & Interview Details</h2>
          <dl className="grid grid-cols-2 gap-y-1 text-sm">
            <dt className="text-muted-foreground">Applicant</dt>
            <dd className="font-medium">{dossier.applicant.fullName}</dd>
            <dt className="text-muted-foreground">Application #</dt>
            <dd>{dossier.applicant.applicationNumber}</dd>
            <dt className="text-muted-foreground">Programme</dt>
            <dd>{dossier.applicant.programmeName || "—"}</dd>
            <dt className="text-muted-foreground">Round</dt>
            <dd>{dossier.interview.roundName}</dd>
            <dt className="text-muted-foreground">Scheduled</dt>
            <dd>{formatDisplayDateTime(dossier.interview.scheduledAt)}</dd>
            <dt className="text-muted-foreground">Mode / Venue</dt>
            <dd>
              {dossier.interview.mode}
              {dossier.interview.venue ? ` · ${dossier.interview.venue}` : ""}
            </dd>
          </dl>
          {dossier.interview.meetingLink ? (
            <div className="pt-2">
              <a
                href={dossier.interview.meetingLink}
                target="_blank"
                rel="noopener noreferrer"
                className="text-sm font-medium text-primary underline"
              >
                Join Interview Meeting Link
              </a>
            </div>
          ) : null}
        </div>

        <div className="rounded-lg border bg-card p-4 space-y-2">
          <h2 className="text-sm font-semibold">Authorized MET Result</h2>
          {dossier.authorizedMetSummary ? (
            <dl className="grid grid-cols-2 gap-y-1 text-sm">
              <dt className="text-muted-foreground">Assessment</dt>
              <dd className="font-medium">{dossier.authorizedMetSummary.testTitle}</dd>
              <dt className="text-muted-foreground">Score</dt>
              <dd>
                {dossier.authorizedMetSummary.score ?? "—"} /{" "}
                {dossier.authorizedMetSummary.maxScore ?? "—"} (
                {dossier.authorizedMetSummary.percentage != null
                  ? `${dossier.authorizedMetSummary.percentage}%`
                  : "—"}
                )
              </dd>
              <dt className="text-muted-foreground">Result</dt>
              <dd className="font-medium">{dossier.authorizedMetSummary.result ?? "—"}</dd>
              <dt className="text-muted-foreground">Submitted</dt>
              <dd>{formatDisplayDateTime(dossier.authorizedMetSummary.submittedAt)}</dd>
            </dl>
          ) : (
            <p className="text-sm text-muted-foreground">
              No finalized official MET result is on record yet.
            </p>
          )}
        </div>
      </div>

      <div className="rounded-lg border bg-card p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold">Evaluation Criteria & Scoring</h2>
            <p className="text-xs text-muted-foreground">
              Criteria are loaded dynamically from the configured interview round. Final submission is immediately visible to Admissions.
            </p>
          </div>
          <span className="text-xs text-muted-foreground" aria-live="polite">
            {isSubmitted
              ? `Submitted ${formatDisplayDateTime(dossier.evaluation?.submittedAt ?? null)}`
              : draftState === "saving"
                ? "Auto-saving draft…"
                : draftState === "saved"
                  ? "Draft auto-saved"
                  : draftState === "error"
                    ? "Auto-save failed — use Save Draft"
                    : ""}
          </span>
        </div>

        {dossier.criteria.length === 0 ? (
          <div className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
            No evaluation criteria have been configured for this round yet. Final evaluation criteria will be loaded automatically once configured by Admissions.
          </div>
        ) : (
          <div className="space-y-3">
            {dossier.criteria.map((c) => (
              <div key={c.id} className="grid gap-3 rounded-md border p-3 md:grid-cols-12">
                <div className="md:col-span-5">
                  <p className="text-sm font-medium">
                    {c.name} {c.isRequired ? <span className="text-red-600">*</span> : null}
                  </p>
                  {c.description ? (
                    <p className="text-xs text-muted-foreground">{c.description}</p>
                  ) : null}
                </div>
                <div className="md:col-span-3">
                  <label className="block text-xs text-muted-foreground mb-1">
                    Score (0 – {c.maximumScore})
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={c.maximumScore}
                    step="0.5"
                    disabled={isSubmitted}
                    value={scores[c.id]?.score ?? ""}
                    onChange={(e) =>
                      setScores((prev) => ({
                        ...prev,
                        [c.id]: { ...prev[c.id], score: e.target.value, remarks: prev[c.id]?.remarks ?? "" },
                      }))
                    }
                    className="w-full rounded-md border px-3 py-1.5 text-sm"
                  />
                </div>
                <div className="md:col-span-4">
                  <label className="block text-xs text-muted-foreground mb-1">Criterion Remarks</label>
                  <input
                    type="text"
                    disabled={isSubmitted}
                    value={scores[c.id]?.remarks ?? ""}
                    onChange={(e) =>
                      setScores((prev) => ({
                        ...prev,
                        [c.id]: { ...prev[c.id], score: prev[c.id]?.score ?? "", remarks: e.target.value },
                      }))
                    }
                    className="w-full rounded-md border px-3 py-1.5 text-sm"
                  />
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <label className="block text-xs font-medium mb-1">Overall Recommendation</label>
            <select
              disabled={isSubmitted}
              value={recommendation}
              onChange={(e) =>
                setRecommendation(e.target.value as "RECOMMEND" | "HOLD" | "NOT_RECOMMEND" | "")
              }
              className="w-full rounded-md border bg-background px-3 py-2 text-sm"
            >
              <option value="">Select recommendation…</option>
              <option value="RECOMMEND">Recommend</option>
              <option value="HOLD">Hold</option>
              <option value="NOT_RECOMMEND">Not Recommend</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Overall Remarks</label>
            <textarea
              rows={3}
              disabled={isSubmitted}
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              className="w-full rounded-md border bg-background px-3 py-2 text-sm"
            />
          </div>
        </div>

        {error ? (
          <p role="alert" className="text-sm text-red-700">
            {error}
          </p>
        ) : null}
        {message ? (
          <p role="status" className="text-sm text-emerald-700">
            {message}
          </p>
        ) : null}

        {!isSubmitted ? (
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" onClick={handleManualDraftSave}>
              Save Draft
            </Button>
            <Button type="button" loading={submitting} onClick={handleSubmit}>
              Submit Final Evaluation
            </Button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
