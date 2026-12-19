"use client";
import { useActionResultToast } from "@/components/feedback/use-action-result-toast";
import { useGuardedMutation } from "@/components/feedback/use-guarded-mutation";

import { useActionState, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useIssmConfirm } from "@/components/feedback/issm-confirm-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  AdmissionsField,
  AdmissionsPageHeader,
  AdmissionsSectionCard,
  admissionsControlClassName,
} from "@/components/admissions/ui";
import {
  archiveMetTestAction,
  duplicateMetTestAction,
  publishMetTestAction,
  saveMetQuestionsAction,
  updateMetTestDraftAction,
  type AdmissionsMetTestActionResult,
} from "@/server/actions/admissions-met-tests";
import {
  ASSESSMENT_QUESTION_KINDS,
  ASSESSMENT_QUESTION_KIND_LABELS,
  applyQuestionKind,
  questionKindOf,
  type AssessmentQuestionKind,
} from "@/lib/admissions/assessment-center";
import { HTML_ASSESSMENT_GUIDE, buildHtmlAssessmentDocument, htmlAssessmentPublishErrors } from "@/lib/admissions/html-assessment";
import {
  MET_RUNNER_READY,
  questionsReadyToSave,
  type AdmissionMetQuestion,
  type AdmissionMetTestDetail,
} from "@/lib/admissions/met-tests";
import { MET_SHORT_TEXT_WARNING } from "@/lib/admissions/met-runner";

function blankQuestion(index: number): AdmissionMetQuestion {
  return {
    question_type: "SINGLE_CHOICE",
    prompt: "",
    options: ["A", "B", "C", "D"],
    correct_answer: ["A"],
    marks: 1,
    negative_marks: 0,
    sort_order: index,
  };
}

export function AdmissionsMetTestEditor({
  test,
  institutionId,
  canManage,
  building = false,
}: {
  test: AdmissionMetTestDetail;
  institutionId: string;
  canManage: boolean;
  building?: boolean;
}) {
  const router = useRouter();
  const { report } = useGuardedMutation();
  const { confirm } = useIssmConfirm();
  const [questions, setQuestions] = useState<AdmissionMetQuestion[]>(
    test.questions.length > 0 ? test.questions : [blankQuestion(0)],
  );
  const questionsRef = useRef(questions);
  useEffect(() => {
    questionsRef.current = questions;
  }, [questions]);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [htmlSource, setHtmlSource] = useState(test.html_source ?? "");
  const [savedHtml, setSavedHtml] = useState(test.html_source ?? "");
  const [savedQuestions, setSavedQuestions] = useState(questions);
  const [htmlPreview, setHtmlPreview] = useState(false);
  const [htmlFullscreen, setHtmlFullscreen] = useState(false);
  const builderDirty =
    htmlSource !== savedHtml || JSON.stringify(questions) !== JSON.stringify(savedQuestions);
  const detailsHref = `/admissions/assessments?tab=create&method=${test.delivery_mode === "HTML" ? "HTML" : "NATIVE"}&draft=${test.id}&wizard=details`;

  useEffect(() => {
    if (!builderDirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [builderDirty]);

  const confirmLeave = (href: string) => (event: { preventDefault(): void }) => {
    if (!builderDirty) return;
    event.preventDefault();
    void confirm({
      action: "CUSTOM",
      title: "Leave this assessment?",
      message: "Unsaved builder changes will be lost.",
      confirmLabel: "Leave",
      destructive: true,
    }).then((ok) => {
      if (ok) router.push(href);
    });
  };
  const hasShortText = questions.some((q) => questionKindOf(q) === "DESCRIPTIVE" || questionKindOf(q) === "SHORT_ANSWER");
  const htmlProblems = test.delivery_mode === "HTML" ? htmlAssessmentPublishErrors(htmlSource) : [];

  const run = async (
    action: (formData: FormData) => Promise<AdmissionsMetTestActionResult>,
    formData: FormData,
  ) => {
    const result = await action(formData);
    if (result.ok) {
      setError(null);
      setMessage(result.message);
      router.refresh();
    } else {
      setMessage(null);
      setError(result.message);
    }
    return result;
  };

  const [saveResult, saveAction, savePending] = useActionState(
    async (_prev: AdmissionsMetTestActionResult | null, formData: FormData) => {
      const draft = questionsRef.current;
      const ready = questionsReadyToSave(draft);
      if (draft.length > 0 && ready.length === 0) {
        const message = "Each question needs a prompt.";
        setMessage(null);
        setError(message);
        return { ok: false as const, message };
      }
      formData.set("questionsJson", JSON.stringify(ready));
      const result = await run(saveMetQuestionsAction, formData);
      if (result.ok) {
        const next = ready.length > 0 ? ready : [blankQuestion(0)];
        setQuestions(next);
        setSavedQuestions(next);
      }
      return result;
    },
    null,
  );
  useActionResultToast(saveResult);

  return (
    <div className="space-y-4">
      <AdmissionsPageHeader
        title={test.title}
        description={`${test.code} · ${test.status} · ${test.duration_minutes} min · pass ${test.pass_mark}`}
        actions={
          <div className="flex flex-wrap gap-2">
            {building ? (
              <Button asChild size="sm" variant="outline">
                <Link href={detailsHref} onClick={confirmLeave(detailsHref)}>
                  Back
                </Link>
              </Button>
            ) : null}
            <Button asChild size="sm" variant="outline">
              <Link href="/admissions/assessments?tab=library" onClick={confirmLeave("/admissions/assessments?tab=library")}>
                Assessment Library
              </Link>
            </Button>
          </div>
        }
      />

      {building ? (
        <p className="rounded border border-[var(--issm-line)] bg-[var(--issm-surface)] px-3 py-2 text-sm">
          Step 3 of 3 — Build the assessment. Save the draft, preview it, then publish.
        </p>
      ) : null}

      {!MET_RUNNER_READY ? (
        <p className="rounded border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          Student MET runner is not ready. Builder and publish are available; do not expect timed
          attempts from this screen yet.
        </p>
      ) : (
        <p className="rounded border border-sky-200 bg-sky-50 px-3 py-2 text-sm text-sky-950">
          Published tests can be sent from an application&apos;s Assessment tab (Send MET). Answer
          keys are never shown to students.
        </p>
      )}

      {hasShortText ? (
        <p
          className="rounded border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950"
          role="alert"
        >
          <strong>This test contains SHORT_TEXT questions.</strong> {MET_SHORT_TEXT_WARNING}
        </p>
      ) : null}

      {message ? <p className="text-sm text-emerald-800">{message}</p> : null}
      {error ? (
        <p className="text-sm text-red-700" role="alert">
          {error}
        </p>
      ) : null}

      {canManage && test.status === "DRAFT" ? (
        <AdmissionsSectionCard title="Test configuration">
          <form data-issm-confirm="save"
            className="grid gap-3 md:grid-cols-2"
            action={async (formData) => {
              report(await run(updateMetTestDraftAction, formData));
            }}
          >
            <input type="hidden" name="institutionId" value={institutionId} />
            <input type="hidden" name="id" value={test.id} />
            <AdmissionsField id="code" label="Assessment code">
              <Input id="code" value={test.code} readOnly aria-readonly="true" />
            </AdmissionsField>
            <AdmissionsField id="title" label="Title" required>
              <Input id="title" name="title" defaultValue={test.title} required />
            </AdmissionsField>
            <AdmissionsField id="durationMinutes" label="Duration (minutes)">
              <Input
                id="durationMinutes"
                name="durationMinutes"
                type="number"
                defaultValue={test.duration_minutes}
              />
            </AdmissionsField>
            <AdmissionsField id="passMark" label="Pass mark">
              <Input id="passMark" name="passMark" type="number" defaultValue={test.pass_mark} />
            </AdmissionsField>
            <AdmissionsField id="instructions" label="Candidate instructions" className="md:col-span-2">
              <textarea
                id="instructions"
                name="instructions"
                className={admissionsControlClassName}
                rows={3}
                defaultValue={test.instructions ?? ""}
              />
            </AdmissionsField>
            {test.delivery_mode === "HTML" ? (
              <p className="text-sm text-[var(--issm-muted)] md:col-span-2">
                Camera cannot be required for a custom HTML assessment. The sandbox cannot receive a
                camera stream without access to cookies, tokens, or this application. Use a native
                assessment when a camera is required.
                <input type="hidden" name="cameraRequired" value="false" />
              </p>
            ) : (
              <div className="space-y-3 md:col-span-2">
                <label className="flex items-center gap-2 text-sm">
                  <input type="hidden" name="cameraRequired" value="false" />
                  <input type="checkbox" name="cameraRequired" value="true" defaultChecked={test.camera_required} />
                  Camera required
                </label>
                <label className="flex flex-col gap-1 text-sm">
                  Monitoring still interval
                  <select
                    name="snapshotIntervalMinutes"
                    defaultValue={String(test.snapshot_interval_minutes ?? 3)}
                    className="h-10 rounded-md border px-3"
                  >
                    <option value="1">Every 1 minute</option>
                    <option value="2">Every 2 minutes</option>
                    <option value="3">Every 3 minutes (default)</option>
                    <option value="5">Every 5 minutes</option>
                  </select>
                </label>
              </div>
            )}
            <label className="flex items-center gap-2 text-sm">
              <input type="hidden" name="monitorTabSwitch" value="false" />
              <input type="checkbox" name="monitorTabSwitch" value="true" defaultChecked={test.monitor_tab_switch} />
              Tab-switch monitoring
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input type="hidden" name="monitorFullscreen" value="false" />
              <input type="checkbox" name="monitorFullscreen" value="true" defaultChecked={test.monitor_fullscreen} />
              Fullscreen monitoring
            </label>
            <div className="md:col-span-2">
              <Button type="submit" size="sm">
                Save draft
              </Button>
            </div>
          </form>
        </AdmissionsSectionCard>
      ) : null}

      {test.delivery_mode === "HTML" && canManage && test.status === "DRAFT" ? (
        <AdmissionsSectionCard title="Custom HTML" description={HTML_ASSESSMENT_GUIDE}>
          <form data-issm-confirm="save"
            className="space-y-3"
            action={async (formData) => {
              formData.set("htmlSource", htmlSource);
              const result = await run(updateMetTestDraftAction, formData);
              report(result);
              if (result.ok) setSavedHtml(htmlSource);
            }}
          >
            <input type="hidden" name="institutionId" value={institutionId} />
            <input type="hidden" name="id" value={test.id} />
            <label className="block text-sm font-medium" htmlFor="htmlSource">
              Assessment HTML
            </label>
            <textarea
              id="htmlSource"
              value={htmlSource}
              onChange={(event) => setHtmlSource(event.target.value)}
              spellCheck={false}
              className={`${admissionsControlClassName} min-h-80 font-mono text-xs`}
            />
            {htmlProblems.length > 0 ? (
              <ul className="m-0 list-disc pl-5 text-sm text-amber-900">
                {htmlProblems.map((problem) => (
                  <li key={problem}>{problem}</li>
                ))}
              </ul>
            ) : (
              <p className="m-0 text-sm text-emerald-800">The submission contract is present.</p>
            )}
            <div className="flex flex-wrap gap-2">
              <Button type="submit" size="sm">
                Save draft
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={() => setHtmlPreview((value) => !value)}>
                {htmlPreview ? "Hide preview" : "Preview"}
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={() => setHtmlFullscreen(true)}>
                Fullscreen preview
              </Button>
            </div>
          </form>
          <form
            className="mt-3"
            action={async (formData) => {
              const ok = await confirm({
                action: "UPDATE",
                title: "Publish this HTML assessment?",
                message: "Are you sure you want to update this information?",
                consequence: "It cannot be edited in place after publishing.",
                confirmLabel: "Publish",
              });
              if (!ok) return;
              report(await run(publishMetTestAction, formData));
            }}
          >
            <input type="hidden" name="institutionId" value={institutionId} />
            <input type="hidden" name="testId" value={test.id} />
            <Button type="submit" size="sm">
              Publish Assessment
            </Button>
          </form>
          {htmlPreview ? (
            <iframe
              title="HTML assessment preview"
              sandbox="allow-scripts"
              srcDoc={buildHtmlAssessmentDocument(htmlSource)}
              className="mt-3 h-96 w-full rounded border bg-white"
            />
          ) : null}
          {htmlFullscreen ? (
            <div className="fixed inset-0 z-50 flex flex-col bg-background p-4">
              <div className="mb-3 flex items-center justify-between gap-3">
                <p className="m-0 text-sm">Preview only. A submission here is not saved.</p>
                <Button type="button" size="sm" variant="outline" onClick={() => setHtmlFullscreen(false)}>
                  Close
                </Button>
              </div>
              <iframe
                title="Fullscreen HTML assessment preview"
                sandbox="allow-scripts"
                srcDoc={buildHtmlAssessmentDocument(htmlSource)}
                className="min-h-0 flex-1 rounded border bg-white"
              />
            </div>
          ) : null}
        </AdmissionsSectionCard>
      ) : null}

      {test.status !== "DRAFT" ? (
        <AdmissionsSectionCard
          title="Published version"
          description="Published assessments stay locked and keep their code. New version creates a separate draft and assigns the next code."
        >
          <form data-issm-confirm="save"
            className="flex flex-wrap items-end gap-2"
            action={async (formData) => {
              const result = await run(duplicateMetTestAction, formData);
              report(result);
              if (result.ok && result.id) router.push(`/admissions/applications/met-tests/${result.id}`);
            }}
          >
            <input type="hidden" name="institutionId" value={institutionId} />
            <input type="hidden" name="testId" value={test.id} />
            <Button type="submit" size="sm">
              New version
            </Button>
          </form>
        </AdmissionsSectionCard>
      ) : null}

      {test.delivery_mode === "HTML" ? null : (
      <AdmissionsSectionCard title="Question bank" description="Objective questions are marked on the server. Descriptive answers stay pending until a counsellor reviews them.">
        <div className="space-y-3">
          {questions.map((question, index) => (
            <div
              key={index}
              className="grid gap-2 rounded border border-[var(--issm-line)] p-3 md:grid-cols-2"
            >
              <AdmissionsField id={`prompt-${index}`} label="Prompt" className="md:col-span-2" required>
                <Input
                  id={`prompt-${index}`}
                  value={question.prompt}
                  onChange={(e) => {
                    const next = [...questions];
                    next[index] = { ...question, prompt: e.target.value };
                    setQuestions(next);
                  }}
                />
              </AdmissionsField>
              <AdmissionsField id={`type-${index}`} label="Type">
                <select
                  id={`type-${index}`}
                  className={admissionsControlClassName}
                  value={questionKindOf(question)}
                  onChange={(e) => {
                    const next = [...questions];
                    next[index] = applyQuestionKind(question, e.target.value as AssessmentQuestionKind);
                    setQuestions(next);
                  }}
                >
                  {ASSESSMENT_QUESTION_KINDS.map((kind) => (
                    <option key={kind} value={kind}>
                      {ASSESSMENT_QUESTION_KIND_LABELS[kind]}
                    </option>
                  ))}
                </select>
              </AdmissionsField>
              {questionKindOf(question) === "DESCRIPTIVE" ? (
                <p className="text-xs text-amber-900 md:col-span-2" role="note">
                  Descriptive answers stay pending until an authorised reviewer marks them.
                </p>
              ) : null}
              <AdmissionsField id={`marks-${index}`} label="Marks">
                <Input
                  id={`marks-${index}`}
                  type="number"
                  value={question.marks ?? 1}
                  onChange={(e) => {
                    const next = [...questions];
                    next[index] = { ...question, marks: Number(e.target.value) };
                    setQuestions(next);
                  }}
                />
              </AdmissionsField>
              <AdmissionsField id={`opts-${index}`} label="Options (comma-separated)" className="md:col-span-2">
                <Input
                  id={`opts-${index}`}
                  value={(question.options ?? []).map(String).join(", ")}
                  onChange={(e) => {
                    const next = [...questions];
                    next[index] = {
                      ...question,
                      options: e.target.value
                        .split(",")
                        .map((v) => v.trim())
                        .filter(Boolean),
                    };
                    setQuestions(next);
                  }}
                />
              </AdmissionsField>
              {canManage && test.status === "DRAFT" ? (
                <div className="md:col-span-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => setQuestions((current) => current.filter((_, item) => item !== index))}
                  >
                    Remove question
                  </Button>
                </div>
              ) : null}
              <AdmissionsField id={`ans-${index}`} label="Correct answer(s)" className="md:col-span-2">
                <Input
                  id={`ans-${index}`}
                  value={(question.correct_answer ?? []).map(String).join(", ")}
                  onChange={(e) => {
                    const next = [...questions];
                    next[index] = {
                      ...question,
                      correct_answer: e.target.value
                        .split(",")
                        .map((v) => v.trim())
                        .filter(Boolean),
                    };
                    setQuestions(next);
                  }}
                />
              </AdmissionsField>
            </div>
          ))}
          {canManage && test.status === "DRAFT" ? (
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setQuestions((q) => [...q, blankQuestion(q.length)])}
              >
                Add question
              </Button>
              <form data-issm-confirm="save" action={saveAction}>
                <input type="hidden" name="institutionId" value={institutionId} />
                <input type="hidden" name="testId" value={test.id} />
                <Button
                  type="submit"
                  size="sm"
                  disabled={savePending}
                  onClick={(event) => {
                    const draft = questionsRef.current;
                    const ready = questionsReadyToSave(draft);
                    if (draft.length === 0 || ready.length > 0) return;
                    event.preventDefault();
                    const nextMessage = "Each question needs a prompt.";
                    setMessage(null);
                    setError(nextMessage);
                    report({ ok: false, message: nextMessage });
                  }}
                 loading={savePending} loadingLabel="Saving…">
                  Save questions
                </Button>
              </form>
              <form
                action={async (formData) => {
                  const ok = await confirm({
                    action: "UPDATE",
                    title: "Publish this assessment?",
                    message: "Are you sure you want to update this information?",
                    consequence:
                      "Published tests cannot be edited in place. Use New version after publishing.",
                    confirmLabel: "Publish",
                  });
                  if (!ok) return;
                  report(await run(publishMetTestAction, formData));
                }}
              >
                <input type="hidden" name="institutionId" value={institutionId} />
                <input type="hidden" name="testId" value={test.id} />
                <Button type="submit" size="sm">
                  Publish Assessment
                </Button>
              </form>
              <form data-issm-confirm="delete"
                action={async (formData) => {
                  report(await run(archiveMetTestAction, formData));
                }}
              >
                <input type="hidden" name="institutionId" value={institutionId} />
                <input type="hidden" name="testId" value={test.id} />
                <Button type="submit" size="sm" variant="ghost">
                  Archive
                </Button>
              </form>
            </div>
          ) : null}
        </div>
      </AdmissionsSectionCard>
      )}
    </div>
  );
}
