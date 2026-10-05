"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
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
  publishMetTestAction,
  saveMetQuestionsAction,
  updateMetTestDraftAction,
  type AdmissionsMetTestActionResult,
} from "@/server/actions/admissions-met-tests";
import {
  MET_RUNNER_READY,
  type AdmissionMetQuestion,
  type AdmissionMetQuestionType,
  type AdmissionMetTestDetail,
} from "@/lib/admissions/met-tests";
import { MET_SHORT_TEXT_WARNING } from "@/lib/admissions/met-runner";

const Q_TYPES: AdmissionMetQuestionType[] = [
  "SINGLE_CHOICE",
  "MULTIPLE_CHOICE",
  "NUMBER",
  "SHORT_TEXT",
];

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
}: {
  test: AdmissionMetTestDetail;
  institutionId: string;
  canManage: boolean;
}) {
  const router = useRouter();
  const [questions, setQuestions] = useState<AdmissionMetQuestion[]>(
    test.questions.length > 0 ? test.questions : [blankQuestion(0)],
  );
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const hasShortText = questions.some((q) => q.question_type === "SHORT_TEXT");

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

  const [, saveAction, savePending] = useActionState(
    async (_prev: AdmissionsMetTestActionResult | null, formData: FormData) => {
      formData.set("questionsJson", JSON.stringify(questions));
      return run(saveMetQuestionsAction, formData);
    },
    null,
  );

  return (
    <div className="space-y-4">
      <AdmissionsPageHeader
        title={test.title}
        description={`${test.code} · ${test.status} · ${test.duration_minutes} min · pass ${test.pass_mark}`}
        actions={
          <Button asChild size="sm" variant="outline">
            <Link href="/admissions/applications/met-tests">All tests</Link>
          </Button>
        }
      />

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
          <form
            className="grid gap-3 md:grid-cols-2"
            action={async (formData) => {
              await run(updateMetTestDraftAction, formData);
            }}
          >
            <input type="hidden" name="institutionId" value={institutionId} />
            <input type="hidden" name="id" value={test.id} />
            <AdmissionsField id="code" label="Code" required>
              <Input id="code" name="code" defaultValue={test.code} required />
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
            <div className="md:col-span-2">
              <Button type="submit" size="sm">
                Save draft
              </Button>
            </div>
          </form>
        </AdmissionsSectionCard>
      ) : null}

      <AdmissionsSectionCard title="Question bank" description="Prefer auto-scorable types (single choice, multiple choice, number). Correct answers must match an option exactly.">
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
                  value={question.question_type}
                  onChange={(e) => {
                    const next = [...questions];
                    next[index] = {
                      ...question,
                      question_type: e.target.value as AdmissionMetQuestionType,
                    };
                    setQuestions(next);
                  }}
                >
                  {Q_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {type === "SHORT_TEXT" ? "SHORT_TEXT (manual review — not recommended)" : type}
                    </option>
                  ))}
                </select>
              </AdmissionsField>
              {question.question_type === "SHORT_TEXT" ? (
                <p className="text-xs text-amber-900 md:col-span-2" role="note">
                  SHORT_TEXT forces PENDING_REVIEW for every attempt. Use SINGLE_CHOICE,
                  MULTIPLE_CHOICE or NUMBER for production tests.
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
              <form action={saveAction}>
                <input type="hidden" name="institutionId" value={institutionId} />
                <input type="hidden" name="testId" value={test.id} />
                <Button type="submit" size="sm" disabled={savePending}>
                  {savePending ? "Saving…" : "Save questions"}
                </Button>
              </form>
              <form
                action={async (formData) => {
                  await run(publishMetTestAction, formData);
                }}
              >
                <input type="hidden" name="institutionId" value={institutionId} />
                <input type="hidden" name="testId" value={test.id} />
                <Button type="submit" size="sm">
                  Publish
                </Button>
              </form>
              <form
                action={async (formData) => {
                  await run(archiveMetTestAction, formData);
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
    </div>
  );
}
