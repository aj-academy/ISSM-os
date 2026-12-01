"use client";
import { useActionResultToast } from "@/components/feedback/use-action-result-toast";
import { useGuardedMutation } from "@/components/feedback/use-guarded-mutation";

import { useActionState, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Copy,
  ExternalLink,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  AdmissionsField,
  AdmissionsModal,
  AdmissionsSectionCard,
  AdmissionsStatusBadge,
  admissionsControlClassName,
} from "@/components/admissions/ui";
import { CANONICAL_MAPPING_KEYS } from "@/lib/admissions/application-form-mapping";
import {
  FORM_CANONICAL_PRESETS,
  FORM_QUESTION_TYPE_PRESETS,
  questionFromPreset,
  questionsFingerprint,
  type FormQuestionPreset,
} from "@/lib/admissions/form-question-presets";
import {
  FORM_DOCUMENT_MAPPING_PREFIX,
  documentTypeCodeFromMappingKey,
} from "@/lib/admissions/form-upload-policy";
import {
  archiveFormAction,
  duplicateFormAction,
  ensurePublicLinkAction,
  publishFormAction,
  saveFormQuestionsAction,
  unpublishFormAction,
  updateFormDraftAction,
  type AdmissionsFormActionResult,
} from "@/server/actions/admissions-application-forms";
import type {
  AdmissionFormDetail,
  AdmissionFormQuestion,
  AdmissionFormQuestionType,
} from "@/server/services/admissions/application-forms";

const QUESTION_TYPES: AdmissionFormQuestionType[] = [
  "SHORT_TEXT",
  "LONG_TEXT",
  "EMAIL",
  "PHONE",
  "NUMBER",
  "DATE",
  "DROPDOWN",
  "RADIO",
  "CHECKBOX",
  "MULTI_SELECT",
  "DECLARATION",
  "FILE_UPLOAD",
];

const FORMS_LIST_HREF = "/admissions/applications/forms";

function blankQuestion(index: number): AdmissionFormQuestion {
  return {
    question_key: `q_${index + 1}`,
    label: "",
    question_type: "SHORT_TEXT",
    required: false,
    options: [],
    mapping_key: null,
    sort_order: index,
  };
}

function statusTone(status: string) {
  switch (status) {
    case "PUBLISHED":
      return "success" as const;
    case "ARCHIVED":
      return "neutral" as const;
    default:
      return "warning" as const;
  }
}

function humanType(type: string) {
  return type.replace(/_/g, " ").toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
}

export function AdmissionsApplicationFormEditor({
  form,
  institutionId,
  canManage,
}: {
  form: AdmissionFormDetail;
  institutionId: string;
  canManage: boolean;
}) {
  const router = useRouter();
  const { ask, report } = useGuardedMutation();
  const saveLock = useRef(false);
  const initialQuestions =
    form.draftQuestions.length > 0 ? form.draftQuestions : [blankQuestion(0)];
  const [questions, setQuestions] = useState<AdmissionFormQuestion[]>(initialQuestions);
  const [savedFingerprint, setSavedFingerprint] = useState(() =>
    questionsFingerprint(initialQuestions),
  );
  const [code, setCode] = useState(form.code);
  const [title, setTitle] = useState(form.title);
  const [formType, setFormType] = useState(form.form_type);
  const [description, setDescription] = useState(form.description ?? "");
  const [detailsDirty, setDetailsDirty] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [exitOpen, setExitOpen] = useState(false);
  const [editIndex, setEditIndex] = useState<number | null>(null);
  const [editDraft, setEditDraft] = useState<AdmissionFormQuestion | null>(null);
  const [copied, setCopied] = useState(false);

  const questionsDirty = questionsFingerprint(questions) !== savedFingerprint;
  const isDirty = detailsDirty || questionsDirty;

  const publicUrl = useMemo(() => {
    if (!form.publicLink?.slug) return null;
    return `/forms/${form.publicLink.slug}`;
  }, [form.publicLink?.slug]);

  useEffect(() => {
    if (!isDirty) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [isDirty]);

  const run = useCallback(
    async (
      action: (formData: FormData) => Promise<AdmissionsFormActionResult>,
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
    },
    [router],
  );

  const [saveQuestionsResult, saveQuestionsAction, savePending] = useActionState(
    async (_prev: AdmissionsFormActionResult | null, formData: FormData) => {
      formData.set("questionsJson", JSON.stringify(questions));
      const result = await run(saveFormQuestionsAction, formData);
      if (result.ok) setSavedFingerprint(questionsFingerprint(questions));
      return result;
    },
    null,
  );
  useActionResultToast(saveQuestionsResult);

  async function saveDetails() {
    const formData = new FormData();
    formData.set("institutionId", institutionId);
    formData.set("id", form.id);
    formData.set("code", code);
    formData.set("title", title);
    formData.set("formType", formType);
    formData.set("description", description);
    const result = await run(updateFormDraftAction, formData);
    if (result.ok) setDetailsDirty(false);
    report(result);
    return result;
  }

  async function saveAll() {
    if (detailsDirty) {
      const detailsResult = await saveDetails();
      if (!detailsResult.ok) return detailsResult;
    }
    if (questionsDirty && canManage) {
      const formData = new FormData();
      formData.set("institutionId", institutionId);
      formData.set("formId", form.id);
      formData.set("questionsJson", JSON.stringify(questions));
      const result = await run(saveFormQuestionsAction, formData);
      if (result.ok) setSavedFingerprint(questionsFingerprint(questions));
      report(result);
      return result;
    }
    return { ok: true as const, message: "Nothing to save." };
  }

  async function runLockedSave<T>(work: () => Promise<T>): Promise<T | undefined> {
    if (saveLock.current) return undefined;
    saveLock.current = true;
    try {
      return await work();
    } finally {
      saveLock.current = false;
    }
  }

  async function runConfirmedSave(work: () => Promise<unknown>) {
    if (saveLock.current) return;
    saveLock.current = true;
    try {
      const accepted = await ask("SAVE");
      if (!accepted) return;
      await work();
    } finally {
      saveLock.current = false;
    }
  }

  function requestExit() {
    if (isDirty) {
      setExitOpen(true);
      return;
    }
    router.push(FORMS_LIST_HREF);
  }

  function addPreset(preset: FormQuestionPreset) {
    setQuestions((current) => [...current, questionFromPreset(preset, current.length)]);
  }

  function moveQuestion(index: number, direction: -1 | 1) {
    setQuestions((current) => {
      const target = index + direction;
      if (target < 0 || target >= current.length) return current;
      const next = [...current];
      const [item] = next.splice(index, 1);
      next.splice(target, 0, item);
      return next.map((q, i) => ({ ...q, sort_order: i }));
    });
  }

  function duplicateQuestion(index: number) {
    setQuestions((current) => {
      const source = current[index];
      const copy: AdmissionFormQuestion = {
        ...source,
        question_key: `${source.question_key}_copy_${current.length + 1}`,
        label: `${source.label || "Question"} (copy)`,
        sort_order: current.length,
      };
      const next = [...current];
      next.splice(index + 1, 0, copy);
      return next.map((q, i) => ({ ...q, sort_order: i }));
    });
  }

  function removeQuestion(index: number) {
    setQuestions((current) => {
      if (current.length <= 1) return current;
      return current.filter((_, i) => i !== index).map((q, i) => ({ ...q, sort_order: i }));
    });
    setEditIndex((current) => {
      if (current == null) return null;
      if (current === index) return null;
      if (current > index) return current - 1;
      return current;
    });
  }

  async function copyPublicLink() {
    if (!publicUrl) return;
    const absolute =
      typeof window !== "undefined" ? `${window.location.origin}${publicUrl}` : publicUrl;
    try {
      await navigator.clipboard.writeText(absolute);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setMessage(absolute);
    }
  }

  function openQuestionEditor(index: number) {
    const question = questions[index];
    if (!question) return;
    setEditIndex(index);
    setEditDraft({ ...question, options: [...(question.options ?? [])] });
  }

  function closeQuestionEditor() {
    setEditIndex(null);
    setEditDraft(null);
  }

  function commitQuestionEditor() {
    if (editIndex == null || !editDraft) {
      closeQuestionEditor();
      return;
    }
    const label = editDraft.label.trim();
    const key = editDraft.question_key.trim();
    if (!label || !key) {
      setError("Question label and key are required.");
      return;
    }
    setQuestions((current) => {
      const next = [...current];
      next[editIndex] = {
        ...editDraft,
        label,
        question_key: key,
        options: [...(editDraft.options ?? [])],
      };
      return next;
    });
    setError(null);
    closeQuestionEditor();
  }

  return (
    <div className="max-w-full min-w-0 space-y-4 overflow-x-hidden">
      <header className="rounded-[2px] border border-[var(--issm-line)] bg-[var(--issm-surface)] p-3 shadow-[var(--issm-shadow-soft)] sm:p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={requestExit}
                className="issm-adm-focus-ring inline-flex min-h-[40px] items-center gap-1.5 rounded-[2px] border border-[var(--issm-line)] bg-white px-3 text-[13px] font-semibold text-[var(--issm-ink)] hover:border-[var(--issm-brand)]/40 hover:bg-[var(--issm-brand-soft)]/40"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden />
                Back to Forms
              </button>
              <AdmissionsStatusBadge label={form.status} tone={statusTone(form.status)} />
              {isDirty ? (
                <span className="rounded-[2px] bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                  Unsaved changes
                </span>
              ) : null}
            </div>
            <div>
              <h1 className="m-0 text-xl font-bold tracking-tight text-[var(--issm-ink)] sm:text-2xl">
                {title || form.title}
              </h1>
              <p className="m-0 mt-1 text-[12px] text-[var(--issm-muted)]">
                {code || form.code} · {formType} · Form builder
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {publicUrl ? (
              <Button asChild size="sm" variant="outline">
                <Link href={publicUrl} target="_blank" rel="noreferrer">
                  <ExternalLink className="mr-1.5 h-3.5 w-3.5" aria-hidden />
                  Preview
                </Link>
              </Button>
            ) : null}
            {canManage ? (
              <>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={savePending || (!detailsDirty && !questionsDirty)}
                  onClick={() => {
                    void runConfirmedSave(saveAll);
                  }}
                 loading={savePending} loadingLabel="Saving…">
                  Save Draft
                </Button>
                {form.status === "PUBLISHED" ? (
                  <form data-issm-confirm="save"
                    action={async (formData) => {
                      report(await run(unpublishFormAction, formData));
                    }}
                  >
                    <input type="hidden" name="institutionId" value={institutionId} />
                    <input type="hidden" name="formId" value={form.id} />
                    <Button type="submit" size="sm" variant="outline">
                      Unpublish
                    </Button>
                  </form>
                ) : (
                  <form data-issm-confirm="save"
                    action={async (formData) => {
                      report(await run(publishFormAction, formData));
                    }}
                  >
                    <input type="hidden" name="institutionId" value={institutionId} />
                    <input type="hidden" name="formId" value={form.id} />
                    <Button type="submit" size="sm">
                      Publish
                    </Button>
                  </form>
                )}
                <form data-issm-confirm="save"
                  action={async (formData) => {
                    const result = await run(duplicateFormAction, formData);
                    report(result);
                    if (result.ok && result.id) {
                      router.push(`/admissions/applications/forms/${result.id}`);
                    }
                  }}
                >
                  <input type="hidden" name="institutionId" value={institutionId} />
                  <input type="hidden" name="formId" value={form.id} />
                  <input type="hidden" name="code" value={`${form.code}-COPY`} />
                  <input type="hidden" name="title" value={`${form.title} (Copy)`} />
                  <Button type="submit" size="sm" variant="outline">
                    Duplicate
                  </Button>
                </form>
                <form data-issm-confirm="delete"
                  action={async (formData) => {
                    report(await run(archiveFormAction, formData));
                  }}
                >
                  <input type="hidden" name="institutionId" value={institutionId} />
                  <input type="hidden" name="formId" value={form.id} />
                  <Button type="submit" size="sm" variant="ghost">
                    Archive
                  </Button>
                </form>
              </>
            ) : null}
            <Button type="button" size="sm" variant="outline" onClick={requestExit}>
              Close
            </Button>
          </div>
        </div>
      </header>

      {message ? (
        <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
          {message}
        </p>
      ) : null}
      {error ? (
        <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">
          {error}
        </p>
      ) : null}

      <div className="grid gap-4 xl:grid-cols-[minmax(0,0.95fr)_minmax(0,1.25fr)]">
        <div className="space-y-4">
          {canManage ? (
            <AdmissionsSectionCard
              title="Form summary"
              description="Update the basics staff and applicants will recognize."
            >
              <div className="grid gap-3">
                <AdmissionsField id="title" label="Title" required>
                  <Input
                    id="title"
                    value={title}
                    onChange={(e) => {
                      setTitle(e.target.value);
                      setDetailsDirty(true);
                    }}
                  />
                </AdmissionsField>
                <div className="grid gap-3 sm:grid-cols-2">
                  <AdmissionsField id="code" label="Code" required>
                    <Input
                      id="code"
                      value={code}
                      onChange={(e) => {
                        setCode(e.target.value);
                        setDetailsDirty(true);
                      }}
                    />
                  </AdmissionsField>
                  <AdmissionsField id="formType" label="Type">
                    <select
                      id="formType"
                      className={admissionsControlClassName}
                      value={formType}
                      onChange={(e) => {
                        setFormType(e.target.value as typeof formType);
                        setDetailsDirty(true);
                      }}
                    >
                      <option value="APPLICATION">APPLICATION</option>
                      <option value="ENQUIRY">ENQUIRY</option>
                      <option value="CUSTOM">CUSTOM</option>
                    </select>
                  </AdmissionsField>
                </div>
                <AdmissionsField id="description" label="Description">
                  <textarea
                    id="description"
                    value={description}
                    rows={3}
                    className={admissionsControlClassName}
                    onChange={(e) => {
                      setDescription(e.target.value);
                      setDetailsDirty(true);
                    }}
                  />
                </AdmissionsField>
                <Button type="button" size="sm" onClick={() => void runConfirmedSave(saveDetails)} disabled={!detailsDirty}>
                  Save details
                </Button>
              </div>
            </AdmissionsSectionCard>
          ) : null}

          <AdmissionsSectionCard
            title="Publish & sharing"
            description="Control who can open this form publicly."
          >
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <AdmissionsStatusBadge label={form.status} tone={statusTone(form.status)} />
                <span className="text-[12px] text-[var(--issm-muted)]">
                  {form.status === "PUBLISHED"
                    ? "Live for applicants with the public link."
                    : "Draft forms are not publicly submittable."}
                </span>
              </div>
              {canManage ? (
                <div className="flex flex-wrap gap-2">
                  <form data-issm-confirm="save"
                    action={async (formData) => {
                      const result = await run(ensurePublicLinkAction, formData);
                      report(result);
                      if (result.ok && result.slug) {
                        setMessage(`Public link ready: /forms/${result.slug}`);
                      }
                    }}
                  >
                    <input type="hidden" name="institutionId" value={institutionId} />
                    <input type="hidden" name="formId" value={form.id} />
                    <Button type="submit" size="sm" variant="outline">
                      Ensure public link
                    </Button>
                  </form>
                  {publicUrl ? (
                    <>
                      <Button type="button" size="sm" variant="outline" onClick={() => void copyPublicLink()}>
                        <Copy className="mr-1.5 h-3.5 w-3.5" aria-hidden />
                        {copied ? "Copied" : "Copy link"}
                      </Button>
                      <Button asChild size="sm" variant="outline">
                        <Link href={publicUrl} target="_blank" rel="noreferrer">
                          Open public form
                        </Link>
                      </Button>
                    </>
                  ) : null}
                </div>
              ) : null}
              {publicUrl ? (
                <p className="m-0 break-all rounded-lg bg-[var(--issm-brand-soft)]/50 px-3 py-2 font-mono text-[12px] text-[var(--issm-ink)]">
                  {publicUrl}
                </p>
              ) : (
                <p className="m-0 text-sm text-[var(--issm-muted)]">
                  Publish the form, then ensure a public link to share `/forms/[slug]`.
                </p>
              )}
            </div>
          </AdmissionsSectionCard>

          {canManage ? (
            <AdmissionsSectionCard
              title="Quick add"
              description="Add common fields in one click. Edit details in the question list."
            >
              <div className="space-y-3">
                <div>
                  <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
                    Question types
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {FORM_QUESTION_TYPE_PRESETS.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => addPreset(preset)}
                        className="inline-flex min-h-[36px] items-center rounded-[2px] border border-[var(--issm-line)] bg-white px-3 text-[12px] font-semibold text-[var(--issm-ink)] hover:border-[var(--issm-brand)]/50 hover:bg-[var(--issm-brand-soft)]/45"
                      >
                        <Plus className="mr-1 h-3.5 w-3.5" aria-hidden />
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
                    Canonical presets
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {FORM_CANONICAL_PRESETS.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => addPreset(preset)}
                        className="inline-flex min-h-[36px] items-center rounded-[2px] border border-[var(--issm-brand)]/25 bg-[var(--issm-brand-soft)]/55 px-3 text-[12px] font-semibold text-[var(--issm-brand-dark)] hover:bg-[var(--issm-brand-soft)]"
                      >
                        <Plus className="mr-1 h-3.5 w-3.5" aria-hidden />
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </AdmissionsSectionCard>
          ) : null}
        </div>

        <AdmissionsSectionCard
          title="Questions"
          description="Draft schema only. Published submissions keep the published version."
          actions={
            canManage ? (
              <form data-issm-confirm="save" action={saveQuestionsAction}>
                <input type="hidden" name="institutionId" value={institutionId} />
                <input type="hidden" name="formId" value={form.id} />
                <Button
                  type="submit"
                  size="sm"
                  className="rounded-[2px] bg-[var(--issm-brand)] text-white hover:bg-[var(--issm-brand-dark)]"
                  disabled={savePending || !questionsDirty}
                >
                  {savePending ? "Saving…" : "Save questions"}
                </Button>
              </form>
            ) : null
          }
        >
          <div className="space-y-2">
            {questions.map((question, index) => (
              <article
                key={`question-row-${index}`}
                className="grid grid-cols-[2.5rem_minmax(0,1fr)_auto] items-start gap-2 rounded-[2px] border border-[var(--issm-line)] bg-white p-3 sm:gap-3"
              >
                <div className="flex h-9 w-9 items-center justify-center rounded-[2px] bg-[var(--issm-bg)] text-[11px] font-bold text-[var(--issm-muted)]">
                  Q{index + 1}
                </div>
                <div className="min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="rounded-[2px] bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-700">
                      {humanType(question.question_type)}
                    </span>
                    {question.required ? (
                      <span className="rounded-[2px] bg-rose-50 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700">
                        Required
                      </span>
                    ) : null}
                    {question.mapping_key ? (
                      <span className="rounded-[2px] bg-[var(--issm-brand-soft)] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[var(--issm-brand-dark)]">
                        {question.mapping_key}
                      </span>
                    ) : null}
                  </div>
                  <h3 className="m-0 truncate text-[14px] font-semibold text-[var(--issm-ink)]">
                    {question.label?.trim() || "Untitled question"}
                  </h3>
                  <p className="m-0 font-mono text-[11px] text-[var(--issm-muted)]">
                    {question.question_key || "—"}
                  </p>
                </div>
                {canManage ? (
                  <div className="flex shrink-0 flex-wrap items-center justify-end gap-1">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-8 rounded-[2px] px-2"
                      onClick={() => openQuestionEditor(index)}
                      data-issm-click="off"
                      aria-label={`Edit question ${index + 1}`}
                    >
                      <Pencil className="h-3.5 w-3.5" aria-hidden />
                      <span className="ml-1 hidden sm:inline">Edit</span>
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-8 rounded-[2px] px-2"
                      onClick={() => moveQuestion(index, -1)}
                      disabled={index === 0}
                      aria-label="Move up"
                    >
                      ↑
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-8 rounded-[2px] px-2"
                      onClick={() => moveQuestion(index, 1)}
                      disabled={index === questions.length - 1}
                      aria-label="Move down"
                    >
                      ↓
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-8 rounded-[2px] px-2"
                      onClick={() => duplicateQuestion(index)}
                      aria-label="Duplicate question"
                    >
                      <Copy className="h-3.5 w-3.5" aria-hidden />
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-8 rounded-[2px] px-2 text-[var(--issm-brand)]"
                      onClick={() => removeQuestion(index)}
                      disabled={questions.length <= 1}
                      aria-label="Delete question"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden />
                    </Button>
                  </div>
                ) : null}
              </article>
            ))}

            {canManage ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="rounded-[2px]"
                onClick={() => {
                  setQuestions((q) => {
                    const next = [...q, blankQuestion(q.length)];
                    return next;
                  });
                }}
              >
                <Plus className="mr-1.5 h-3.5 w-3.5" aria-hidden />
                Add blank question
              </Button>
            ) : null}
          </div>
        </AdmissionsSectionCard>
      </div>

      <AdmissionsModal
        open={exitOpen}
        onClose={() => setExitOpen(false)}
        title="Leave form editor?"
        description="You have unsaved changes. Choose how to continue."
        size="sm"
        footer={
          <>
            <Button type="button" variant="outline" onClick={() => setExitOpen(false)}>
              Continue editing
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setExitOpen(false);
                router.push(FORMS_LIST_HREF);
              }}
            >
              Discard & Exit
            </Button>
            <Button
              type="button"
              onClick={() => {
                void (async () => {
                  const result = await runLockedSave(saveAll);
                  if (result?.ok) {
                    setExitOpen(false);
                    router.push(FORMS_LIST_HREF);
                  }
                })();
              }}
            >
              Save & Exit
            </Button>
          </>
        }
      >
        <p className="m-0 text-sm text-[var(--issm-muted)]">
          Saving keeps draft details and questions before returning to All Forms.
        </p>
      </AdmissionsModal>

      <AdmissionsModal
        open={editIndex != null && editDraft != null}
        onClose={closeQuestionEditor}
        title={editIndex != null ? `Edit question ${editIndex + 1}` : "Edit question"}
        description="Update label, type, mapping, and options. Click Apply to keep changes."
        size="lg"
        footer={
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="outline" className="rounded-[2px]" onClick={closeQuestionEditor}>
              Cancel
            </Button>
            <Button
              type="button"
              className="rounded-[2px] bg-[var(--issm-brand)] text-white hover:bg-[var(--issm-brand-dark)]"
              onClick={commitQuestionEditor}
            >
              Apply
            </Button>
          </div>
        }
      >
        {editDraft ? (
          <div className="grid gap-3 md:grid-cols-2">
            <AdmissionsField id="edit-label" label="Label" required>
              <Input
                id="edit-label"
                value={editDraft.label}
                autoComplete="off"
                onChange={(e) => {
                  setEditDraft((current) =>
                    current ? { ...current, label: e.target.value } : current,
                  );
                }}
              />
            </AdmissionsField>
            <AdmissionsField id="edit-key" label="Question key" required>
              <Input
                id="edit-key"
                value={editDraft.question_key}
                autoComplete="off"
                onChange={(e) => {
                  setEditDraft((current) =>
                    current ? { ...current, question_key: e.target.value } : current,
                  );
                }}
              />
            </AdmissionsField>
            <AdmissionsField id="edit-type" label="Type">
              <select
                id="edit-type"
                className={admissionsControlClassName}
                value={editDraft.question_type}
                onChange={(e) => {
                  const nextType = e.target.value as AdmissionFormQuestionType;
                  setEditDraft((current) => {
                    if (!current) return current;
                    const hadDocumentMapping =
                      documentTypeCodeFromMappingKey(current.mapping_key) !== null;
                    return {
                      ...current,
                      question_type: nextType,
                      mapping_key:
                        nextType === "FILE_UPLOAD"
                          ? hadDocumentMapping
                            ? current.mapping_key
                            : null
                          : hadDocumentMapping
                            ? null
                            : current.mapping_key,
                    };
                  });
                }}
              >
                {QUESTION_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {type}
                  </option>
                ))}
              </select>
            </AdmissionsField>
            {editDraft.question_type === "FILE_UPLOAD" ? (
              <AdmissionsField
                id="edit-doc"
                label="Document type code"
                help="Optional. Example: AADHAAR. PDF/JPG/PNG, max 5 MB."
              >
                <Input
                  id="edit-doc"
                  value={documentTypeCodeFromMappingKey(editDraft.mapping_key) ?? ""}
                  placeholder="DOCUMENT_TYPE_CODE"
                  autoComplete="off"
                  onChange={(e) => {
                    const nextCode = e.target.value.trim().toUpperCase();
                    setEditDraft((current) =>
                      current
                        ? {
                            ...current,
                            mapping_key: nextCode
                              ? `${FORM_DOCUMENT_MAPPING_PREFIX}${nextCode}`
                              : null,
                          }
                        : current,
                    );
                  }}
                />
              </AdmissionsField>
            ) : (
              <AdmissionsField id="edit-map" label="Canonical mapping">
                <select
                  id="edit-map"
                  className={admissionsControlClassName}
                  value={editDraft.mapping_key ?? ""}
                  onChange={(e) => {
                    setEditDraft((current) =>
                      current
                        ? { ...current, mapping_key: e.target.value || null }
                        : current,
                    );
                  }}
                >
                  <option value="">Custom answer only</option>
                  {CANONICAL_MAPPING_KEYS.map((key) => (
                    <option key={key} value={key}>
                      {key}
                    </option>
                  ))}
                </select>
              </AdmissionsField>
            )}
            <label className="flex items-center gap-2 text-sm md:col-span-2">
              <input
                type="checkbox"
                checked={Boolean(editDraft.required)}
                onChange={(e) => {
                  setEditDraft((current) =>
                    current ? { ...current, required: e.target.checked } : current,
                  );
                }}
              />
              Required
            </label>
            {["DROPDOWN", "RADIO", "CHECKBOX", "MULTI_SELECT"].includes(editDraft.question_type) ? (
              <AdmissionsField id="edit-opts" label="Options (comma-separated)" className="md:col-span-2">
                <Input
                  id="edit-opts"
                  value={(editDraft.options ?? []).map(String).join(", ")}
                  autoComplete="off"
                  onChange={(e) => {
                    setEditDraft((current) =>
                      current
                        ? {
                            ...current,
                            options: e.target.value
                              .split(",")
                              .map((value) => value.trim())
                              .filter(Boolean),
                          }
                        : current,
                    );
                  }}
                />
              </AdmissionsField>
            ) : null}
          </div>
        ) : null}
      </AdmissionsModal>
    </div>
  );
}
