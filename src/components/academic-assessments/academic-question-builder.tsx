"use client";
import { useActionResultToast } from "@/components/feedback/use-action-result-toast";
import { useGuardedMutation } from "@/components/feedback/use-guarded-mutation";

import { useActionState, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AssessmentField, assessmentInputClass } from "@/components/academic-assessments/assessment-field";
import { useIssmConfirm } from "@/components/feedback/issm-confirm-provider";
import { Button } from "@/components/ui/button";
import {
  ASSESSMENT_QUESTION_KINDS,
  ASSESSMENT_QUESTION_KIND_LABELS,
  applyQuestionKind,
  questionKindOf,
  type AssessmentQuestionKind,
} from "@/lib/admissions/assessment-center";
import {
  questionsReadyToSave,
  type AcademicAssessmentQuestion,
} from "@/lib/academic/assessment-questions";
import {
  saveAcademicAssessmentQuestionsAction,
  type AcademicAssessmentQuestionsActionResult,
} from "@/server/actions/academic-assessment-questions";
import { AssessmentQuestionSources } from "@/components/academic-assessments/assessment-question-sources";

function blankQuestion(index: number): AcademicAssessmentQuestion {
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

export function AcademicQuestionBuilder({
  assessmentId,
  assessmentTitle,
  basePath,
  canManage,
  initialQuestions,
  building = false,
}: {
  assessmentId: string;
  assessmentTitle: string;
  basePath: string;
  canManage: boolean;
  initialQuestions: AcademicAssessmentQuestion[];
  building?: boolean;
}) {
  const router = useRouter();
  const { confirm } = useIssmConfirm();
  const { report } = useGuardedMutation();
  const [questions, setQuestions] = useState<AcademicAssessmentQuestion[]>(
    initialQuestions.length > 0 ? initialQuestions : [blankQuestion(0)],
  );
  const questionsRef = useRef(questions);
  useEffect(() => {
    questionsRef.current = questions;
  }, [questions]);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [savedQuestions, setSavedQuestions] = useState(questions);
  const builderDirty = JSON.stringify(questions) !== JSON.stringify(savedQuestions);
  const scheduleHref = `${basePath}/${encodeURIComponent(assessmentId)}?mode=edit`;
  const libraryHref = basePath;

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

  const [saveResult, saveAction, savePending] = useActionState(
    async (_prev: AcademicAssessmentQuestionsActionResult | null, formData: FormData) => {
      const draft = questionsRef.current;
      const ready = questionsReadyToSave(draft);
      if (draft.length > 0 && ready.length === 0) {
        const nextMessage = "Each question needs a prompt.";
        setMessage(null);
        setError(nextMessage);
        return { ok: false as const, message: nextMessage };
      }
      formData.set("questionsJson", JSON.stringify(ready));
      formData.set("assessmentId", assessmentId);
      const result = await saveAcademicAssessmentQuestionsAction(formData);
      if (result.ok) {
        setError(null);
        setMessage(result.message);
        const next = result.questions.length > 0 ? result.questions : [blankQuestion(0)];
        setQuestions(next);
        setSavedQuestions(next);
        router.refresh();
      } else {
        setMessage(null);
        setError(result.message);
      }
      return result;
    },
    null,
  );
  useActionResultToast(saveResult);

  return (
    <section
      aria-labelledby="academic-question-builder-title"
      data-academic-question-builder="true"
      className="space-y-3 rounded-md border border-[var(--issm-line)] bg-white p-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-1">
          <h2
            id="academic-question-builder-title"
            className="text-[16px] font-semibold text-[var(--issm-ink)]"
          >
            Question bank
          </h2>
          <p className="text-[12px] text-[var(--issm-muted)]">
            {building
              ? `Step — Build questions for ${assessmentTitle}. Add, edit, then save.`
              : `Native questions for ${assessmentTitle}. Objective items can carry an answer key.`}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {building ? (
            <Button asChild size="compact" variant="outline">
              <Link href={scheduleHref} onClick={confirmLeave(scheduleHref)}>
                Schedule details
              </Link>
            </Button>
          ) : null}
          <Button asChild size="compact" variant="outline">
            <Link href={libraryHref} onClick={confirmLeave(libraryHref)}>
              Assessment library
            </Link>
          </Button>
        </div>
      </div>

      {message ? <p className="text-[13px] text-emerald-800">{message}</p> : null}
      {error ? (
        <p className="text-[13px] text-destructive" role="alert">
          {error}
        </p>
      ) : null}

      <AssessmentQuestionSources
        assessmentId={assessmentId}
        canManage={canManage}
        onImport={(imported) => {
          setQuestions(imported.length > 0 ? imported : [blankQuestion(0)]);
          setMessage(`${imported.length} questions imported into the builder. Save the question bank to keep them.`);
          setError(null);
        }}
      />

      <div className="space-y-3">
        {questions.map((question, index) => (
          <div
            key={question.id ?? `q-${index}`}
            className="grid gap-2 rounded border border-[var(--issm-line)] p-3 md:grid-cols-2"
            data-question-index={index}
          >
            <AssessmentField id={`prompt-${index}`} label="Prompt" className="md:col-span-2" required>
              <input
                id={`prompt-${index}`}
                className={assessmentInputClass}
                value={question.prompt}
                disabled={!canManage}
                onChange={(e) => {
                  const next = [...questions];
                  next[index] = { ...question, prompt: e.target.value };
                  setQuestions(next);
                }}
              />
            </AssessmentField>
            <AssessmentField id={`type-${index}`} label="Type">
              <select
                id={`type-${index}`}
                className={assessmentInputClass}
                value={questionKindOf(question)}
                disabled={!canManage}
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
            </AssessmentField>
            <AssessmentField id={`marks-${index}`} label="Marks">
              <input
                id={`marks-${index}`}
                type="number"
                className={assessmentInputClass}
                value={question.marks ?? 1}
                disabled={!canManage}
                onChange={(e) => {
                  const next = [...questions];
                  next[index] = { ...question, marks: Number(e.target.value) };
                  setQuestions(next);
                }}
              />
            </AssessmentField>
            <AssessmentField id={`opts-${index}`} label="Options (comma-separated)" className="md:col-span-2">
              <input
                id={`opts-${index}`}
                className={assessmentInputClass}
                value={(question.options ?? []).map(String).join(", ")}
                disabled={!canManage || questionKindOf(question) === "DESCRIPTIVE" || questionKindOf(question) === "SHORT_ANSWER" || questionKindOf(question) === "NUMERICAL"}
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
            </AssessmentField>
            <AssessmentField id={`ans-${index}`} label="Correct answer(s)" className="md:col-span-2">
              <input
                id={`ans-${index}`}
                className={assessmentInputClass}
                value={(question.correct_answer ?? []).map(String).join(", ")}
                disabled={!canManage || questionKindOf(question) === "DESCRIPTIVE"}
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
            </AssessmentField>
            {canManage ? (
              <div className="md:col-span-2">
                <Button
                  type="button"
                  size="compact"
                  variant="ghost"
                  onClick={() => {
                    void confirm({
                      action: "DELETE",
                      title: "Remove this question?",
                      message: "Are you sure you want to delete this record?",
                      consequence: "This is only saved when you click Save questions.",
                      confirmLabel: "Remove",
                    }).then((ok) => {
                      if (!ok) return;
                      setQuestions((current) =>
                        current.length <= 1
                          ? [blankQuestion(0)]
                          : current.filter((_, item) => item !== index),
                      );
                    });
                  }}
                >
                  Remove question
                </Button>
              </div>
            ) : null}
          </div>
        ))}

        {canManage ? (
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="compact"
              variant="outline"
              onClick={() => setQuestions((q) => [...q, blankQuestion(q.length)])}
            >
              Add question
            </Button>
            <form data-issm-confirm="save" action={saveAction}>
              <input type="hidden" name="assessmentId" value={assessmentId} />
              <Button
                type="submit"
                size="compact"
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
          </div>
        ) : null}
      </div>
    </section>
  );
}
