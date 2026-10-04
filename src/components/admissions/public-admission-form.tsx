"use client";

import { useState, useTransition } from "react";
import { FORM_UPLOAD_ACCEPT, FORM_UPLOAD_MAX_FILE_MB } from "@/lib/admissions/form-upload-policy";
import { submitPublicAdmissionFormAction } from "@/server/actions/admissions-public-form";
import type { AdmissionFormQuestion } from "@/server/services/admissions/application-forms";

export function PublicAdmissionForm({
  slug,
  questions,
  formType,
}: {
  slug: string;
  questions: AdmissionFormQuestion[];
  formType: string;
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<{
    reference?: string | null;
    applicationNumber?: string | null;
  } | null>(null);

  if (success) {
    return (
      <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-5">
        <h2 className="text-lg font-semibold text-emerald-900">Submission received</h2>
        <p className="mt-2 text-sm text-emerald-800">
          Thank you. Your {formType === "ENQUIRY" ? "enquiry" : "application"} has been recorded.
        </p>
        {success.applicationNumber ? (
          <p className="mt-3 font-mono text-sm text-emerald-950">
            Reference: {success.applicationNumber}
          </p>
        ) : success.reference ? (
          <p className="mt-3 font-mono text-sm text-emerald-950">Reference: {success.reference}</p>
        ) : null}
      </div>
    );
  }

  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        const formData = new FormData(event.currentTarget);
        startTransition(async () => {
          const result = await submitPublicAdmissionFormAction(formData);
          if (!result.ok) {
            setError(result.message);
            setSuccess(null);
            return;
          }
          setError(null);
          setSuccess({
            reference: result.submissionId,
            applicationNumber: result.applicationNumber,
          });
        });
      }}
    >
      <input type="hidden" name="slug" value={slug} />
      {questions
        .slice()
        .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0))
        .map((question) => {
          const name = `answer__${question.question_key}`;
          const common =
            "mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-slate-500";
          return (
            <label key={question.question_key} className="block text-sm font-medium text-slate-800">
              {question.label}
              {question.required ? <span className="text-red-600"> *</span> : null}
              {question.description ? (
                <span className="mt-0.5 block text-xs font-normal text-slate-500">
                  {question.description}
                </span>
              ) : null}
              {question.question_type === "LONG_TEXT" ? (
                <textarea
                  name={name}
                  required={question.required}
                  placeholder={question.placeholder ?? undefined}
                  rows={4}
                  className={common}
                />
              ) : question.question_type === "DROPDOWN" || question.question_type === "RADIO" ? (
                <select name={name} required={question.required} className={common} defaultValue="">
                  <option value="" disabled>
                    Select…
                  </option>
                  {(question.options ?? []).map((option) => (
                    <option key={String(option)} value={String(option)}>
                      {String(option)}
                    </option>
                  ))}
                </select>
              ) : question.question_type === "FILE_UPLOAD" ? (
                <>
                  <input
                    name={name}
                    type="file"
                    required={question.required}
                    accept={FORM_UPLOAD_ACCEPT}
                    className={common}
                  />
                  <span className="mt-1 block text-xs font-normal text-slate-500">
                    PDF, JPG or PNG, up to {FORM_UPLOAD_MAX_FILE_MB} MB.
                  </span>
                </>
              ) : question.question_type === "DECLARATION" ? (
                <span className="mt-2 flex items-start gap-2 text-sm font-normal">
                  <input type="checkbox" name={name} value="yes" required={question.required} className="mt-1" />
                  I agree
                </span>
              ) : question.question_type === "CHECKBOX" || question.question_type === "MULTI_SELECT" ? (
                <div className="mt-2 space-y-1">
                  {(question.options ?? []).map((option) => (
                    <label key={String(option)} className="flex items-center gap-2 text-sm font-normal">
                      <input type="checkbox" name={name} value={String(option)} />
                      {String(option)}
                    </label>
                  ))}
                </div>
              ) : (
                <input
                  name={name}
                  required={question.required}
                  placeholder={question.placeholder ?? undefined}
                  type={
                    question.question_type === "EMAIL"
                      ? "email"
                      : question.question_type === "NUMBER"
                        ? "number"
                        : question.question_type === "DATE"
                          ? "date"
                          : question.question_type === "PHONE"
                            ? "tel"
                            : "text"
                  }
                  className={common}
                />
              )}
            </label>
          );
        })}

      {error ? (
        <p className="text-sm text-red-700" role="alert">
          {error}
        </p>
      ) : null}

      <button
        type="submit"
        disabled={pending}
        className="inline-flex h-11 w-full items-center justify-center rounded-lg bg-slate-900 px-4 text-sm font-semibold text-white disabled:opacity-60"
      >
        {pending ? "Submitting…" : "Submit"}
      </button>
    </form>
  );
}
