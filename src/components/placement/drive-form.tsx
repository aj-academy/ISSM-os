"use client";

import { useMemo, useState } from "react";
import { FileText } from "lucide-react";
import { Field, SelectField, TextField } from "@/components/academic/fields";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { PlacementActionResult } from "@/server/actions/placement";
import {
  PLACEMENT_APPLICATION_AUDIENCE_LABELS,
  PLACEMENT_APPLICATION_AUDIENCES,
  PLACEMENT_APPLICATION_METHOD_LABELS,
  PLACEMENT_APPLICATION_METHODS,
  PLACEMENT_EMPLOYMENT_TYPE_LABELS,
  PLACEMENT_EMPLOYMENT_TYPES,
  PLACEMENT_JD_PDF_MAX_BYTES,
  PLACEMENT_WORK_MODE_LABELS,
  PLACEMENT_WORK_MODES,
  type PlacementApplicationMethod,
  type PlacementJdSource,
} from "@/types/placement";

function formatBytes(size: number) {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

function SegmentedChoice<T extends string>({
  name,
  value,
  options,
  onChange,
}: {
  name: string;
  value: T;
  options: Array<{ value: T; label: string }>;
  onChange: (next: T) => void;
}) {
  return (
    <div
      className="inline-flex max-w-full flex-wrap rounded-[12px] border border-[#E5E7EB] bg-[#F6F8FB] p-1"
      role="group"
    >
      <input type="hidden" name={name} value={value} />
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(option.value)}
            className={cn(
              "rounded-[10px] px-3.5 py-2 text-sm transition-colors",
              active
                ? "bg-[#102A43] font-semibold text-white shadow-sm"
                : "font-medium text-[#173B67] hover:bg-white/80",
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

export function DriveForm({
  companies,
  defaults,
  result,
  variant = "requirement",
}: {
  companies: Array<{ id: string; label: string }>;
  defaults?: Record<string, string>;
  result: PlacementActionResult | null;
  variant?: "requirement" | "schedule" | "full";
}) {
  const errors = result && !result.ok ? result.fieldErrors : undefined;
  const [jdSource, setJdSource] = useState<PlacementJdSource>(
    (defaults?.jdSource as PlacementJdSource | undefined) === "PDF" ? "PDF" : "TYPED",
  );
  const [applicationMethod, setApplicationMethod] = useState<PlacementApplicationMethod>(
    (defaults?.applicationMethod as PlacementApplicationMethod | undefined) === "COMPANY_FORM"
      ? "COMPANY_FORM"
      : "ISSM",
  );
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [pdfRemoved, setPdfRemoved] = useState(false);

  const existingPdfName = defaults?.jdPdfFileName || "";
  const showingExistingPdf = jdSource === "PDF" && !pdfFile && !pdfRemoved && Boolean(existingPdfName);

  const selectedPdfLabel = useMemo(() => {
    if (pdfFile) return pdfFile.name;
    if (showingExistingPdf) return existingPdfName;
    return null;
  }, [existingPdfName, pdfFile, showingExistingPdf]);

  const selectedPdfSizeLabel = (() => {
    if (pdfFile) return formatBytes(pdfFile.size);
    if (showingExistingPdf && defaults?.jdPdfSizeBytes) {
      return formatBytes(Number(defaults.jdPdfSizeBytes));
    }
    return "PDF";
  })();

  return (
    <div className="grid max-w-5xl grid-cols-1 gap-x-6 gap-y-4 md:grid-cols-2">
      {variant !== "schedule" ? (
        <>
          {variant === "full" ? (
            <div className="sm:col-span-2 space-y-2">
              <p className="text-sm font-medium">Drive code</p>
              <p className="text-sm">{defaults?.driveCode || "—"}</p>
            </div>
          ) : null}
          <div className="sm:col-span-2">
            <SelectField
              name="companyId"
              label="Company"
              error={errors?.companyId}
              options={companies}
              defaultValue={defaults?.companyId}
              allowEmpty
              emptyLabel="Select an active company"
            />
          </div>
          <TextField name="title" label="Title" defaultValue={defaults?.title} error={errors?.title} />
          <TextField
            name="jobRole"
            label="Job role"
            defaultValue={defaults?.jobRole}
            error={errors?.jobRole}
          />

          <div className="sm:col-span-2 space-y-3 rounded-md border border-[var(--issm-line)] p-3">
            <div className="space-y-2">
              <p className="text-sm font-medium text-[var(--issm-navy)]">Job Description</p>
              <SegmentedChoice
                name="jdSource"
                value={jdSource}
                onChange={(next) => {
                  setJdSource(next);
                  if (next === "TYPED") {
                    setPdfFile(null);
                    setPdfRemoved(true);
                  } else {
                    setPdfRemoved(false);
                  }
                }}
                options={[
                  { value: "TYPED", label: "Type JD" },
                  { value: "PDF", label: "Upload JD PDF" },
                ]}
              />
            </div>
            {jdSource === "TYPED" ? (
              <div className="grid gap-1 text-sm">
                <label htmlFor="jobDescription" className="sr-only">
                  Job description
                </label>
                <textarea
                  id="jobDescription"
                  name="jobDescription"
                  rows={5}
                  defaultValue={defaults?.jobDescription}
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
                {errors?.jobDescription ? (
                  <p className="text-sm text-destructive">{errors.jobDescription}</p>
                ) : null}
              </div>
            ) : (
              <div className="space-y-2">
                <input type="hidden" name="jobDescription" value={defaults?.jobDescription ?? ""} />
                <input
                  type="file"
                  name="jdPdf"
                  accept="application/pdf,.pdf"
                  className="sr-only"
                  onChange={(event) => {
                    const file = event.target.files?.[0] ?? null;
                    if (file && file.size > PLACEMENT_JD_PDF_MAX_BYTES) {
                      event.target.value = "";
                      setPdfFile(null);
                      return;
                    }
                    setPdfFile(file);
                    setPdfRemoved(false);
                  }}
                />
                {selectedPdfLabel ? (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-[#E5E7EB] bg-[#F6F8FB] px-3.5 py-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-[#E31E24] shadow-[0_1px_2px_rgba(16,42,67,0.06)]">
                        <FileText className="h-5 w-5" aria-hidden />
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-[#102A43]">
                          {selectedPdfLabel}
                        </p>
                        <p className="text-xs text-[var(--issm-muted)]">{selectedPdfSizeLabel}</p>
                      </div>
                    </div>
                    <div className="flex gap-2">
                      <Button
                        type="button"
                        size="compact"
                        variant="outline"
                        onClick={() => {
                          const input = document.querySelector<HTMLInputElement>('input[name="jdPdf"]');
                          input?.click();
                        }}
                      >
                        Replace
                      </Button>
                      <Button
                        type="button"
                        size="compact"
                        variant="ghost"
                        onClick={() => {
                          setPdfFile(null);
                          setPdfRemoved(true);
                          const input = document.querySelector<HTMLInputElement>('input[name="jdPdf"]');
                          if (input) input.value = "";
                        }}
                      >
                        Remove
                      </Button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      const input = document.querySelector<HTMLInputElement>('input[name="jdPdf"]');
                      input?.click();
                    }}
                    className="flex w-full flex-col items-center justify-center gap-2 rounded-[14px] border border-dashed border-[#E5E7EB] bg-[#F6F8FB] px-4 py-6 text-center transition-colors hover:border-[#173B67]/40"
                  >
                    <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-white text-[#173B67] shadow-[0_1px_2px_rgba(16,42,67,0.06)]">
                      <FileText className="h-5 w-5" aria-hidden />
                    </span>
                    <span className="text-sm font-medium text-[#102A43]">Upload JD PDF</span>
                    <span className="text-xs text-[var(--issm-muted)]">PDF up to 10 MB</span>
                  </button>
                )}
                {errors?.jdPdf ? <p className="text-sm text-destructive">{errors.jdPdf}</p> : null}
              </div>
            )}
          </div>

          <Field name="employmentType" label="Employment type" error={errors?.employmentType}>
            <select
              id="employmentType"
              name="employmentType"
              defaultValue={defaults?.employmentType ?? "FULL_TIME"}
              className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
            >
              {PLACEMENT_EMPLOYMENT_TYPES.map((item) => (
                <option key={item} value={item}>
                  {PLACEMENT_EMPLOYMENT_TYPE_LABELS[item]}
                </option>
              ))}
            </select>
          </Field>
          <Field name="applicationAudience" label="Application audience" error={errors?.applicationAudience}>
            <select
              id="applicationAudience"
              name="applicationAudience"
              defaultValue={defaults?.applicationAudience ?? "RESTRICTED"}
              className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
            >
              {PLACEMENT_APPLICATION_AUDIENCES.map((item) => (
                <option key={item} value={item}>
                  {PLACEMENT_APPLICATION_AUDIENCE_LABELS[item]}
                </option>
              ))}
            </select>
          </Field>
          <Field name="workMode" label="Work mode" error={errors?.workMode}>
            <select
              id="workMode"
              name="workMode"
              defaultValue={defaults?.workMode ?? "ONSITE"}
              className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
            >
              {PLACEMENT_WORK_MODES.map((item) => (
                <option key={item} value={item}>
                  {PLACEMENT_WORK_MODE_LABELS[item]}
                </option>
              ))}
            </select>
          </Field>
          <TextField
            name="ctcMin"
            label="CTC min (optional)"
            type="number"
            defaultValue={defaults?.ctcMin}
            error={errors?.ctcMin}
          />
          <TextField
            name="ctcMax"
            label="CTC max (optional)"
            type="number"
            defaultValue={defaults?.ctcMax}
            error={errors?.ctcMax}
          />
          <Field name="ctcCurrency" label="Currency" error={errors?.ctcCurrency}>
            <select
              id="ctcCurrency"
              name="ctcCurrency"
              defaultValue={defaults?.ctcCurrency ?? "INR"}
              className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
            >
              <option value="INR">INR</option>
            </select>
          </Field>
          <TextField
            name="jobLocation"
            label="Location"
            defaultValue={defaults?.jobLocation}
            error={errors?.jobLocation}
          />

          <div className="sm:col-span-2 space-y-3 rounded-md border border-[var(--issm-line)] p-3">
            <div className="space-y-2">
              <p className="text-sm font-medium text-[var(--issm-navy)]">Application Method</p>
              <SegmentedChoice
                name="applicationMethod"
                value={applicationMethod}
                onChange={setApplicationMethod}
                options={PLACEMENT_APPLICATION_METHODS.map((method) => ({
                  value: method,
                  label: PLACEMENT_APPLICATION_METHOD_LABELS[method],
                }))}
              />
            </div>
            {applicationMethod === "COMPANY_FORM" ? (
              <div className="space-y-2">
                <Field
                  name="companyApplicationUrl"
                  label="Company Application Form URL"
                  error={errors?.companyApplicationUrl}
                >
                  <input
                    id="companyApplicationUrl"
                    name="companyApplicationUrl"
                    defaultValue={defaults?.companyApplicationUrl}
                    placeholder="https://company.com/careers/apply"
                    className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                  />
                </Field>
                {defaults?.companyApplicationUrl ? (
                  <a
                    href={defaults.companyApplicationUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-sm font-medium text-[var(--issm-navy)] underline"
                  >
                    Open link
                  </a>
                ) : null}
              </div>
            ) : (
              <input type="hidden" name="companyApplicationUrl" value="" />
            )}
          </div>
        </>
      ) : null}
      {variant === "schedule" ? (
        <>
          <input type="hidden" name="companyId" value={defaults?.companyId ?? ""} />
          <input type="hidden" name="title" value={defaults?.title ?? ""} />
          <input type="hidden" name="jobRole" value={defaults?.jobRole ?? ""} />
          <input type="hidden" name="jobDescription" value={defaults?.jobDescription ?? ""} />
          <input type="hidden" name="jdSource" value={defaults?.jdSource ?? "TYPED"} />
          <input type="hidden" name="employmentType" value={defaults?.employmentType ?? "FULL_TIME"} />
          <input type="hidden" name="workMode" value={defaults?.workMode ?? "ONSITE"} />
          <input
            type="hidden"
            name="applicationAudience"
            value={defaults?.applicationAudience ?? "RESTRICTED"}
          />
          <input
            type="hidden"
            name="applicationMethod"
            value={defaults?.applicationMethod ?? "ISSM"}
          />
          <input
            type="hidden"
            name="companyApplicationUrl"
            value={defaults?.companyApplicationUrl ?? ""}
          />
          <input type="hidden" name="ctcMin" value={defaults?.ctcMin ?? ""} />
          <input type="hidden" name="ctcMax" value={defaults?.ctcMax ?? ""} />
          <input type="hidden" name="ctcCurrency" value={defaults?.ctcCurrency ?? "INR"} />
          <input type="hidden" name="jobLocation" value={defaults?.jobLocation ?? ""} />
          <input type="hidden" name="internalNotes" value={defaults?.internalNotes ?? ""} />
        </>
      ) : null}
      {variant !== "requirement" ? (
        <>
          <TextField
            name="registrationOpensAt"
            label="Registration opens"
            type="datetime-local"
            defaultValue={defaults?.registrationOpensAt}
            error={errors?.registrationOpensAt}
          />
          <TextField
            name="registrationDeadline"
            label="Registration deadline"
            type="datetime-local"
            defaultValue={defaults?.registrationDeadline}
            error={errors?.registrationDeadline}
          />
          <TextField
            name="driveStartAt"
            label="Drive start"
            type="datetime-local"
            defaultValue={defaults?.driveStartAt}
            error={errors?.driveStartAt}
          />
          <TextField
            name="driveEndAt"
            label="Drive end (optional)"
            type="datetime-local"
            defaultValue={defaults?.driveEndAt}
            error={errors?.driveEndAt}
          />
        </>
      ) : null}
      {variant !== "schedule" ? (
        <div className="sm:col-span-2">
          <Field name="internalNotes" label="Internal notes (optional)" error={errors?.internalNotes}>
            <textarea
              id="internalNotes"
              name="internalNotes"
              rows={4}
              defaultValue={defaults?.internalNotes}
              className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          </Field>
        </div>
      ) : null}
      {result && !result.ok ? (
        <p role="alert" className="sm:col-span-2 text-sm text-destructive">
          {result.message}
        </p>
      ) : null}
    </div>
  );
}
