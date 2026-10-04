"use client";

import { useActionState, useMemo, useState } from "react";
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
import { CANONICAL_MAPPING_KEYS } from "@/lib/admissions/application-form-mapping";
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
  const [questions, setQuestions] = useState<AdmissionFormQuestion[]>(
    form.draftQuestions.length > 0 ? form.draftQuestions : [blankQuestion(0)],
  );
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const publicUrl = useMemo(() => {
    if (!form.publicLink?.slug) return null;
    return `/forms/${form.publicLink.slug}`;
  }, [form.publicLink?.slug]);

  const run = async (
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
  };

  const [, saveQuestionsAction, savePending] = useActionState(
    async (_prev: AdmissionsFormActionResult | null, formData: FormData) => {
      formData.set("questionsJson", JSON.stringify(questions));
      return run(saveFormQuestionsAction, formData);
    },
    null,
  );

  return (
    <div className="space-y-4">
      <AdmissionsPageHeader
        title={form.title}
        description={`${form.code} · ${form.form_type} · ${form.status}`}
        actions={
          <Button asChild size="sm" variant="outline">
            <Link href="/admissions/applications/forms">All forms</Link>
          </Button>
        }
      />

      {message ? <p className="text-sm text-emerald-800">{message}</p> : null}
      {error ? (
        <p className="text-sm text-red-700" role="alert">
          {error}
        </p>
      ) : null}

      {canManage ? (
        <AdmissionsSectionCard title="Form details">
          <form
            className="grid gap-3 md:grid-cols-2"
            action={async (formData) => {
              await run(updateFormDraftAction, formData);
            }}
          >
            <input type="hidden" name="institutionId" value={institutionId} />
            <input type="hidden" name="id" value={form.id} />
            <AdmissionsField id="code" label="Code" required>
              <Input id="code" name="code" defaultValue={form.code} required />
            </AdmissionsField>
            <AdmissionsField id="title" label="Title" required>
              <Input id="title" name="title" defaultValue={form.title} required />
            </AdmissionsField>
            <AdmissionsField id="formType" label="Type">
              <select
                id="formType"
                name="formType"
                className={admissionsControlClassName}
                defaultValue={form.form_type}
              >
                <option value="APPLICATION">APPLICATION</option>
                <option value="ENQUIRY">ENQUIRY</option>
                <option value="CUSTOM">CUSTOM</option>
              </select>
            </AdmissionsField>
            <AdmissionsField id="description" label="Description">
              <Input id="description" name="description" defaultValue={form.description ?? ""} />
            </AdmissionsField>
            <div className="md:col-span-2">
              <Button type="submit" size="sm">
                Save draft details
              </Button>
            </div>
          </form>
        </AdmissionsSectionCard>
      ) : null}

      <AdmissionsSectionCard
        title="Questions (draft version)"
        description="Published submissions keep the published schema. Edit only the draft version."
      >
        <div className="space-y-3">
          {questions.map((question, index) => (
            <div
              key={`${question.question_key}-${index}`}
              className="grid gap-2 rounded border border-[var(--issm-line)] p-3 md:grid-cols-2"
            >
              <AdmissionsField id={`label-${index}`} label="Label" required>
                <Input
                  id={`label-${index}`}
                  value={question.label}
                  onChange={(e) => {
                    const next = [...questions];
                    next[index] = { ...question, label: e.target.value };
                    setQuestions(next);
                  }}
                />
              </AdmissionsField>
              <AdmissionsField id={`key-${index}`} label="Question key" required>
                <Input
                  id={`key-${index}`}
                  value={question.question_key}
                  onChange={(e) => {
                    const next = [...questions];
                    next[index] = { ...question, question_key: e.target.value };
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
                    const nextType = e.target.value as AdmissionFormQuestionType;
                    const hadDocumentMapping = documentTypeCodeFromMappingKey(question.mapping_key) !== null;
                    next[index] = {
                      ...question,
                      question_type: nextType,
                      // Document links only apply to uploads; canonical keys only to non-uploads.
                      mapping_key:
                        nextType === "FILE_UPLOAD"
                          ? hadDocumentMapping
                            ? question.mapping_key
                            : null
                          : hadDocumentMapping
                            ? null
                            : question.mapping_key,
                    };
                    setQuestions(next);
                  }}
                >
                  {QUESTION_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {type}
                    </option>
                  ))}
                </select>
              </AdmissionsField>
              {question.question_type === "FILE_UPLOAD" ? (
                <AdmissionsField
                  id={`doc-${index}`}
                  label="Document type code (optional)"
                  help="Links the upload to an application document type, e.g. AADHAAR. PDF/JPG/PNG, max 5 MB."
                >
                  <Input
                    id={`doc-${index}`}
                    value={documentTypeCodeFromMappingKey(question.mapping_key) ?? ""}
                    placeholder="DOCUMENT_TYPE_CODE"
                    onChange={(e) => {
                      const code = e.target.value.trim().toUpperCase();
                      const next = [...questions];
                      next[index] = {
                        ...question,
                        mapping_key: code ? `${FORM_DOCUMENT_MAPPING_PREFIX}${code}` : null,
                      };
                      setQuestions(next);
                    }}
                  />
                </AdmissionsField>
              ) : (
                <AdmissionsField id={`map-${index}`} label="Canonical mapping">
                  <select
                    id={`map-${index}`}
                    className={admissionsControlClassName}
                    value={question.mapping_key ?? ""}
                    onChange={(e) => {
                      const next = [...questions];
                      next[index] = {
                        ...question,
                        mapping_key: e.target.value || null,
                      };
                      setQuestions(next);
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
                  checked={Boolean(question.required)}
                  onChange={(e) => {
                    const next = [...questions];
                    next[index] = { ...question, required: e.target.checked };
                    setQuestions(next);
                  }}
                />
                Required
              </label>
              {["DROPDOWN", "RADIO", "CHECKBOX", "MULTI_SELECT"].includes(question.question_type) ? (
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
              ) : null}
            </div>
          ))}
          {canManage ? (
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setQuestions((q) => [...q, blankQuestion(q.length)])}
              >
                Add question
              </Button>
              <form action={saveQuestionsAction}>
                <input type="hidden" name="institutionId" value={institutionId} />
                <input type="hidden" name="formId" value={form.id} />
                <Button type="submit" size="sm" disabled={savePending}>
                  {savePending ? "Saving…" : "Save questions"}
                </Button>
              </form>
            </div>
          ) : null}
        </div>
      </AdmissionsSectionCard>

      {canManage ? (
        <AdmissionsSectionCard title="Publish & public link">
          <div className="flex flex-wrap gap-2">
            <form
              action={async (formData) => {
                await run(publishFormAction, formData);
              }}
            >
              <input type="hidden" name="institutionId" value={institutionId} />
              <input type="hidden" name="formId" value={form.id} />
              <Button type="submit" size="sm">
                Publish
              </Button>
            </form>
            <form
              action={async (formData) => {
                await run(unpublishFormAction, formData);
              }}
            >
              <input type="hidden" name="institutionId" value={institutionId} />
              <input type="hidden" name="formId" value={form.id} />
              <Button type="submit" size="sm" variant="outline">
                Unpublish
              </Button>
            </form>
            <form
              action={async (formData) => {
                const result = await run(ensurePublicLinkAction, formData);
                if (result.ok && result.slug) {
                  setMessage(`Public link: /forms/${result.slug}`);
                }
              }}
            >
              <input type="hidden" name="institutionId" value={institutionId} />
              <input type="hidden" name="formId" value={form.id} />
              <Button type="submit" size="sm" variant="outline">
                Ensure public link
              </Button>
            </form>
            <form
              action={async (formData) => {
                const result = await run(duplicateFormAction, formData);
                if (result.ok && result.id) router.push(`/admissions/applications/forms/${result.id}`);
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
            <form
              action={async (formData) => {
                await run(archiveFormAction, formData);
              }}
            >
              <input type="hidden" name="institutionId" value={institutionId} />
              <input type="hidden" name="formId" value={form.id} />
              <Button type="submit" size="sm" variant="ghost">
                Archive
              </Button>
            </form>
          </div>
          {publicUrl ? (
            <p className="mt-3 text-sm">
              Public URL:{" "}
              <Link href={publicUrl} className="font-semibold underline" target="_blank">
                {publicUrl}
              </Link>
            </p>
          ) : (
            <p className="mt-3 text-sm text-[var(--issm-muted)]">
              Publish the form, then ensure a public link to share `/forms/[slug]`.
            </p>
          )}
        </AdmissionsSectionCard>
      ) : null}
    </div>
  );
}
