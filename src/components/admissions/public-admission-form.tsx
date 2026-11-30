"use client";
import { IssmPendingLabel } from "@/components/ux/issm-loader";

import { useEffect, useRef, useState, useTransition } from "react";
import { CheckCircle2, Upload } from "lucide-react";
import { FORM_UPLOAD_ACCEPT, FORM_UPLOAD_MAX_FILE_MB } from "@/lib/admissions/form-upload-policy";
import { submitPublicAdmissionFormAction } from "@/server/actions/admissions-public-form";
import type { AdmissionFormQuestion } from "@/server/services/admissions/application-forms";

const fieldClass =
  "mt-1.5 w-full rounded-xl border border-[#e8d0d7] bg-[#fffafb] px-3.5 py-3 text-sm text-[#1f1216] outline-none transition placeholder:text-[#a98993] focus:border-[#e81848] focus:bg-white focus:ring-4 focus:ring-[#e81848]/15";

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
  const errorRef = useRef<HTMLParagraphElement>(null);
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [error]);

  if (success) {
    return (
      <div className="rounded-2xl border border-emerald-200 bg-gradient-to-b from-emerald-50 to-white px-5 py-8 text-center">
        <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
          <CheckCircle2 className="h-6 w-6" aria-hidden />
        </div>
        <h2 className="text-xl font-bold text-emerald-950">Submission received</h2>
        <p className="mt-2 text-sm leading-relaxed text-emerald-800">
          Thank you. Your {formType === "ENQUIRY" ? "enquiry" : "application"} has been recorded.
          Admissions will contact you if any next step is required.
        </p>
        {success.applicationNumber ? (
          <p className="mt-4 rounded-xl bg-white px-3 py-2 font-mono text-sm text-emerald-950 shadow-sm">
            Reference: {success.applicationNumber}
          </p>
        ) : success.reference ? (
          <p className="mt-4 rounded-xl bg-white px-3 py-2 font-mono text-sm text-emerald-950 shadow-sm">
            Reference: {success.reference}
          </p>
        ) : null}
      </div>
    );
  }

  const sorted = questions.slice().sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));

  return (
    <form
      ref={formRef}
      className="space-y-5"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (pending) return;
        const formEl = event.currentTarget;
        if (!formEl.checkValidity()) {
          setError("Please complete the required fields highlighted below.");
          const firstInvalid = formEl.querySelector<HTMLElement>(":invalid");
          firstInvalid?.focus();
          firstInvalid?.scrollIntoView({ behavior: "smooth", block: "center" });
          return;
        }
        const formData = new FormData(formEl);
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

      {sorted.map((question, index) => {
        const name = `answer__${question.question_key}`;
        const isGrouped =
          question.question_type === "CHECKBOX" ||
          question.question_type === "MULTI_SELECT" ||
          question.question_type === "DECLARATION" ||
          question.question_type === "FILE_UPLOAD";
        return (
          <div
            key={question.question_key}
            className="rounded-xl border border-transparent px-1 py-1 transition hover:border-[#f3e0e5]"
            role={isGrouped ? "group" : undefined}
            aria-labelledby={isGrouped ? `${name}-label` : undefined}
          >
            {isGrouped ? (
              <p id={`${name}-label`} className="block text-sm font-semibold text-[#2a151c]">
                <span className="mr-2 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-[#fff0f4] px-1.5 text-[10px] font-bold text-[#c4123c]">
                  {index + 1}
                </span>
                {question.label}
                {question.required ? (
                  <span className="ml-1 text-[#e81848]" aria-hidden>
                    *
                  </span>
                ) : null}
              </p>
            ) : (
              <label htmlFor={name} className="block text-sm font-semibold text-[#2a151c]">
                <span className="mr-2 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-[#fff0f4] px-1.5 text-[10px] font-bold text-[#c4123c]">
                  {index + 1}
                </span>
                {question.label}
                {question.required ? (
                  <span className="ml-1 text-[#e81848]" aria-hidden>
                    *
                  </span>
                ) : null}
              </label>
            )}
            {question.description ? (
              <p className="mt-1 text-xs leading-relaxed text-[#8a5a67]">{question.description}</p>
            ) : null}

            {question.question_type === "LONG_TEXT" ? (
              <textarea
                id={name}
                name={name}
                required={question.required}
                placeholder={question.placeholder ?? undefined}
                rows={4}
                className={fieldClass}
              />
            ) : question.question_type === "DROPDOWN" || question.question_type === "RADIO" ? (
              <select
                id={name}
                name={name}
                required={question.required}
                className={fieldClass}
                defaultValue=""
              >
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
              <div className="mt-1.5">
                <label
                  htmlFor={name}
                  className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-[#e4b7c2] bg-[#fff5f7] px-4 py-6 text-center transition hover:border-[#e81848] hover:bg-[#fff0f4]"
                >
                  <Upload className="h-5 w-5 text-[#c4123c]" aria-hidden />
                  <span className="text-sm font-semibold text-[#2a151c]">Choose a file to upload</span>
                  <span className="text-xs text-[#8a5a67]">
                    PDF, JPG or PNG · up to {FORM_UPLOAD_MAX_FILE_MB} MB
                  </span>
                  <input
                    id={name}
                    name={name}
                    type="file"
                    required={question.required}
                    accept={FORM_UPLOAD_ACCEPT}
                    className="sr-only"
                  />
                </label>
              </div>
            ) : question.question_type === "DECLARATION" ? (
              <label className="mt-2 flex items-start gap-3 rounded-xl border border-[#e8d0d7] bg-[#fffafb] px-3 py-3 text-sm font-normal text-[#2a151c]">
                <input
                  type="checkbox"
                  name={name}
                  value="yes"
                  required={question.required}
                  className="mt-0.5 h-4 w-4 accent-[#e81848]"
                />
                <span>I agree and confirm the information provided is accurate.</span>
              </label>
            ) : question.question_type === "CHECKBOX" || question.question_type === "MULTI_SELECT" ? (
              <div className="mt-2 space-y-2">
                {(question.options ?? []).map((option) => (
                  <label
                    key={String(option)}
                    className="flex items-center gap-3 rounded-xl border border-[#e8d0d7] bg-[#fffafb] px-3 py-2.5 text-sm font-normal"
                  >
                    <input
                      type="checkbox"
                      name={name}
                      value={String(option)}
                      className="h-4 w-4 accent-[#e81848]"
                    />
                    {String(option)}
                  </label>
                ))}
              </div>
            ) : (
              <input
                id={name}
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
                className={fieldClass}
              />
            )}
          </div>
        );
      })}

      {error ? (
        <p
          ref={errorRef}
          className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
          role="alert"
        >
          {error}
        </p>
      ) : null}

      <div className="sticky bottom-3 z-10 rounded-2xl border border-[#efd5dc] bg-white/95 p-3 shadow-lg backdrop-blur sm:static sm:border-0 sm:bg-transparent sm:p-0 sm:shadow-none sm:backdrop-blur-none">
        <button
          type="submit"
          disabled={pending}
          className="inline-flex h-12 w-full items-center justify-center rounded-xl bg-[linear-gradient(135deg,#e81848,#c4123c)] px-4 text-sm font-bold text-white shadow-md shadow-[#e81848]/25 transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-60"
        >
          <IssmPendingLabel pending={pending} label="Submitting…">Submit application</IssmPendingLabel>
        </button>
      </div>
    </form>
  );
}
