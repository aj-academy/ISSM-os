"use client";

import { useActionState, useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  AdmissionsBackButton,
  AdmissionsDataTable,
  AdmissionsEmptyState,
  AdmissionsErrorState,
  AdmissionsField,
  AdmissionsPageHeader,
  AdmissionsSectionCard,
  AdmissionsStatusBadge,
  admissionsControlClassName,
} from "@/components/admissions/ui";
import {
  inspectLeadImportFileAction,
  previewLeadImportAction,
  type AdmissionsLeadImportActionResult,
} from "@/server/actions/admissions-lead-import";
import {
  ADMISSION_IMPORT_TARGET_FIELD_LABELS,
  ADMISSION_IMPORT_TARGET_FIELDS,
  ADMISSION_LEAD_SOURCE_LABELS,
  type AdmissionImportTargetField,
  type AdmissionLeadImportBatch,
  type AdmissionLeadSource,
} from "@/types/admissions";
import type { ImportColumnMapping } from "@/lib/admissions/import-column-mapping";

const BASE = "/admissions/imports";

const STEPS = [
  { key: 1, label: "Upload" },
  { key: 2, label: "Map Columns" },
  { key: 3, label: "Validate & Preview" },
] as const;

function formatDateTime(value: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function toneForBatchStatus(status: AdmissionLeadImportBatch["status"]) {
  switch (status) {
    case "COMPLETED":
      return "success" as const;
    case "PREVIEWED":
      return "info" as const;
    case "PARTIAL":
      return "warning" as const;
    case "FAILED":
    case "CANCELLED":
      return "danger" as const;
    default:
      return "neutral" as const;
  }
}

function batchStatusLabel(status: AdmissionLeadImportBatch["status"]) {
  switch (status) {
    case "IMPORTING":
      return "Processing";
    case "COMPLETED":
      return "Completed";
    case "PARTIAL":
      return "Completed with errors";
    case "FAILED":
      return "Failed";
    case "PREVIEWED":
      return "Preview ready";
    default:
      return status;
  }
}

export function AdmissionsLeadImportsWorkspace({
  batches,
  staffNamesById,
  sources,
  canManageLeadOps,
  configured,
  loadError,
  roleLabel,
}: {
  batches: AdmissionLeadImportBatch[];
  staffNamesById: Record<string, string>;
  sources: readonly AdmissionLeadSource[];
  canManageLeadOps: boolean;
  configured: boolean;
  loadError?: string;
  roleLabel: string;
}) {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [headers, setHeaders] = useState<string[]>([]);
  const [mapping, setMapping] = useState<ImportColumnMapping>({});
  const [dragActive, setDragActive] = useState(false);
  const [inspectError, setInspectError] = useState<string | null>(null);
  const [inspectPending, startInspect] = useTransition();
  const [step, setStep] = useState<1 | 2 | 3>(1);

  const [previewResult, previewAction, previewPending] = useActionState(
    async (_prev: AdmissionsLeadImportActionResult | null, formData: FormData) => {
      if (file) formData.set("file", file);
      formData.set("columnMappingJson", JSON.stringify(mapping));
      const result = await previewLeadImportAction(formData);
      if (result.ok && result.batchId) {
        formRef.current?.reset();
        setFile(null);
        setHeaders([]);
        setMapping({});
        setStep(1);
        router.push(`${BASE}/${result.batchId}`);
      }
      return result;
    },
    null,
  );

  const usedTargets = useMemo(() => {
    return new Set(
      Object.values(mapping).filter((value) => value !== "ignore") as AdmissionImportTargetField[],
    );
  }, [mapping]);

  const requiredMapped =
    usedTargets.has("student_name") ||
    (usedTargets.has("first_name") && usedTargets.has("last_name"));
  const mobileMapped = usedTargets.has("mobile");

  function acceptFile(next: File | null) {
    if (!next) return;
    setFile(next);
    setInspectError(null);
    const formData = new FormData();
    formData.set("file", next);
    startInspect(async () => {
      const result = await inspectLeadImportFileAction(formData);
      if (!result.ok) {
        setInspectError(result.message);
        setHeaders([]);
        setMapping({});
        setStep(1);
        return;
      }
      setHeaders(result.headers);
      setMapping(result.suggestedMapping);
      setStep(2);
    });
  }

  return (
    <div className="space-y-5">
      <AdmissionsPageHeader
        title="Import Leads"
        description={`Bulk CSV / Excel intake · ${roleLabel}`}
        leading={<AdmissionsBackButton fallbackHref="/admissions/leads" />}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button asChild size="sm" variant="ghost">
              <a href={`${BASE}/template?format=csv`} download>
                Download Sample CSV
              </a>
            </Button>
            <Button asChild size="sm" variant="ghost">
              <a href={`${BASE}/template?format=xlsx`} download>
                Download Sample Excel
              </a>
            </Button>
          </div>
        }
      />

      {!configured ? (
        <AdmissionsEmptyState
          title="Database is not configured"
          description="Connect Supabase before importing leads."
        />
      ) : null}
      {loadError ? (
        <AdmissionsErrorState title="Unable to load import history" description={loadError} />
      ) : null}

      {canManageLeadOps ? (
        <AdmissionsSectionCard
          title="Import wizard"
          description="Upload → map columns → validate & preview. Confirm and results open on the batch page."
        >
          <ol className="mb-4 flex flex-wrap gap-2" aria-label="Import steps">
            {STEPS.map((item) => {
              const active = step === item.key;
              const done = step > item.key;
              return (
                <li
                  key={item.key}
                  className={
                    active
                      ? "inline-flex items-center gap-2 rounded-full bg-[var(--issm-brand)] px-3 py-1.5 text-xs font-bold text-white"
                      : done
                        ? "inline-flex items-center gap-2 rounded-full bg-[var(--issm-green)]/15 px-3 py-1.5 text-xs font-semibold text-[var(--issm-green)]"
                        : "inline-flex items-center gap-2 rounded-full border border-[var(--issm-line)] px-3 py-1.5 text-xs font-semibold text-[var(--issm-muted)]"
                  }
                >
                  <span aria-hidden>{item.key}</span>
                  {item.label}
                </li>
              );
            })}
          </ol>

          {/* STEP 1 — Upload */}
          <div
            className={`mb-4 rounded-lg border border-dashed px-4 py-8 text-center text-sm ${
              dragActive
                ? "border-[var(--issm-blue)] bg-[var(--issm-blue)]/5"
                : "border-[var(--issm-line)] bg-[var(--issm-bg)]"
            }`}
            onDragEnter={(event) => {
              event.preventDefault();
              setDragActive(true);
            }}
            onDragOver={(event) => event.preventDefault()}
            onDragLeave={() => setDragActive(false)}
            onDrop={(event) => {
              event.preventDefault();
              setDragActive(false);
              const dropped = event.dataTransfer.files?.[0] ?? null;
              acceptFile(dropped);
            }}
          >
            <p className="m-0 font-semibold text-[var(--issm-ink)]">
              Drag & drop CSV / XLS / XLSX here
            </p>
            <p className="m-0 mt-1 text-[var(--issm-muted)]">
              Or choose a file. Headers are inspected automatically.
            </p>
            <div className="mt-3 flex justify-center">
              <input
                ref={fileInputRef}
                id="file"
                name="file"
                type="file"
                accept=".csv,.xlsx,.xls"
                className="block w-full max-w-sm text-sm"
                onChange={(event) => acceptFile(event.target.files?.[0] ?? null)}
              />
            </div>
            {file ? (
              <p className="m-0 mt-2 text-xs text-[var(--issm-muted)]">Selected: {file.name}</p>
            ) : null}
            {inspectPending ? (
              <p className="m-0 mt-2 text-xs text-[var(--issm-muted)]">Reading headers…</p>
            ) : null}
            {inspectError ? (
              <p className="m-0 mt-2 text-xs text-red-700" role="alert">
                {inspectError}
              </p>
            ) : null}
          </div>

          {/* STEP 2 — Column mapping */}
          {headers.length > 0 ? (
            <div className="mb-4 space-y-3">
              <h4 className="m-0 text-xs font-semibold uppercase text-[var(--issm-muted)]">
                Column mapping
              </h4>
              <p className="m-0 text-xs text-[var(--issm-muted)]">
                Required: Lead Name (or First + Last) and Mobile. Auto-suggestions can be corrected.
              </p>
              <div className="grid gap-2">
                <div className="hidden grid-cols-[1fr_auto_1fr] gap-2 text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)] sm:grid">
                  <span>File column</span>
                  <span />
                  <span>ISSM field</span>
                </div>
                {headers.map((header) => {
                  const mapped = mapping[header] ?? "ignore";
                  const requiredHint =
                    mapped === "student_name" ||
                    mapped === "first_name" ||
                    mapped === "last_name" ||
                    mapped === "mobile";
                  return (
                    <div
                      key={header}
                      className="grid grid-cols-1 items-center gap-2 text-sm sm:grid-cols-[1fr_auto_1fr]"
                    >
                      <span className="truncate font-medium">
                        {header}
                        {requiredHint ? (
                          <span className="ml-1 text-[10px] text-[var(--issm-brand)]">*</span>
                        ) : null}
                      </span>
                      <span className="hidden text-[var(--issm-muted)] sm:inline">→</span>
                      <select
                        className={admissionsControlClassName}
                        value={mapped}
                        onChange={(event) => {
                          const next = event.target.value as AdmissionImportTargetField;
                          setMapping((prev) => ({ ...prev, [header]: next }));
                        }}
                      >
                        {ADMISSION_IMPORT_TARGET_FIELDS.map((target) => {
                          const taken =
                            target !== "ignore" &&
                            usedTargets.has(target) &&
                            mapping[header] !== target;
                          return (
                            <option key={target} value={target} disabled={taken}>
                              {ADMISSION_IMPORT_TARGET_FIELD_LABELS[target]}
                              {target === "student_name" ||
                              target === "first_name" ||
                              target === "last_name" ||
                              target === "mobile"
                                ? " *"
                                : ""}
                            </option>
                          );
                        })}
                      </select>
                    </div>
                  );
                })}
              </div>
              <div className="flex flex-wrap gap-2">
                <Button type="button" size="sm" variant="outline" onClick={() => setStep(1)}>
                  Back
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={!requiredMapped || !mobileMapped}
                  onClick={() => setStep(3)}
                >
                  Continue to validate
                </Button>
              </div>
              {!requiredMapped || !mobileMapped ? (
                <p className="m-0 text-xs text-[var(--issm-amber)]" role="status">
                  Map Lead Name (or First + Last) and Mobile before continuing.
                </p>
              ) : null}
            </div>
          ) : null}

          {/* STEP 3 — Validate & preview (creates batch + opens detail) */}
          {step >= 3 && headers.length > 0 ? (
            <form ref={formRef} action={previewAction} className="space-y-4 border-t border-[var(--issm-line)] pt-4">
              <p className="m-0 text-sm text-[var(--issm-muted)]">
                Preview validates the full batch, skips duplicates by default, and opens Confirm / Result on the
                next screen. Duplicates are not overwritten.
              </p>
              <div className="grid gap-3 sm:grid-cols-2">
                <AdmissionsField
                  id="fixedSource"
                  label="Source"
                  help="Optional fixed source for the whole import when the file has no source column."
                >
                  <select
                    id="fixedSource"
                    name="fixedSource"
                    className={admissionsControlClassName}
                    defaultValue=""
                  >
                    <option value="">Use source column from file</option>
                    {sources.map((source) => (
                      <option key={source} value={source}>
                        {ADMISSION_LEAD_SOURCE_LABELS[source]}
                      </option>
                    ))}
                  </select>
                </AdmissionsField>
                <AdmissionsField
                  id="assignmentNote"
                  label="Lead assignment"
                  help="Map counsellor_email in the file when present. Unknown counsellors become validation errors. Leave unassigned when no counsellor column is mapped."
                >
                  <div className="rounded-lg border border-[var(--issm-line)] bg-[var(--issm-bg)] px-3 py-2 text-xs text-[var(--issm-muted)]">
                    Leave unassigned / use counsellor column from file
                  </div>
                </AdmissionsField>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button type="button" size="sm" variant="outline" onClick={() => setStep(2)}>
                  Back
                </Button>
                <Button type="submit" disabled={previewPending || !file || headers.length === 0}>
                  {previewPending ? "Validating…" : "Validate & Preview Import"}
                </Button>
              </div>
              {previewResult && !previewResult.ok ? (
                <p className="m-0 text-sm text-red-700" role="alert">
                  {previewResult.message}
                </p>
              ) : null}
              {previewResult?.ok ? (
                <p className="m-0 text-sm text-[var(--issm-green)]">{previewResult.message}</p>
              ) : null}
            </form>
          ) : null}
        </AdmissionsSectionCard>
      ) : (
        <AdmissionsEmptyState
          title="Import requires lead-ops access"
          description="Only Admissions Admin or Manager can upload bulk lead files."
        />
      )}

      <AdmissionsSectionCard title="Import history" description="Recent bulk intake batches">
        {batches.length === 0 ? (
          <AdmissionsEmptyState
            title="No import batches yet"
            description="Upload a sample CSV or Excel file to create the first batch."
          />
        ) : (
          <AdmissionsDataTable>
            <thead className="border-b border-[var(--issm-line)] text-[11px] uppercase tracking-wide text-[var(--issm-muted)]">
              <tr>
                <th className="px-2 py-2 font-semibold">File</th>
                <th className="px-2 py-2 font-semibold">Uploaded</th>
                <th className="px-2 py-2 font-semibold">By</th>
                <th className="px-2 py-2 font-semibold">Rows</th>
                <th className="hidden px-2 py-2 font-semibold md:table-cell">Created</th>
                <th className="hidden px-2 py-2 font-semibold md:table-cell">Skipped</th>
                <th className="hidden px-2 py-2 font-semibold lg:table-cell">Failed</th>
                <th className="px-2 py-2 font-semibold">Status</th>
                <th className="px-2 py-2 font-semibold" />
              </tr>
            </thead>
            <tbody>
              {batches.map((batch) => (
                <tr key={batch.id} className="border-b border-[var(--issm-line)]">
                  <td className="px-2 py-3">{batch.source_filename}</td>
                  <td className="px-2 py-3">{formatDateTime(batch.uploaded_at)}</td>
                  <td className="px-2 py-3">
                    {staffNamesById[batch.uploaded_by ?? ""] ?? batch.uploaded_by?.slice(0, 8) ?? "—"}
                  </td>
                  <td className="px-2 py-3">{batch.total_rows}</td>
                  <td className="hidden px-2 py-3 md:table-cell">{batch.accepted_rows}</td>
                  <td className="hidden px-2 py-3 md:table-cell">{batch.duplicate_rows}</td>
                  <td className="hidden px-2 py-3 lg:table-cell">
                    {batch.invalid_rows + batch.failed_rows}
                  </td>
                  <td className="px-2 py-3">
                    <AdmissionsStatusBadge
                      label={batchStatusLabel(batch.status)}
                      tone={toneForBatchStatus(batch.status)}
                    />
                  </td>
                  <td className="px-2 py-3">
                    <Button asChild size="sm" variant="outline">
                      <Link href={`${BASE}/${batch.id}`}>Open</Link>
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </AdmissionsDataTable>
        )}
      </AdmissionsSectionCard>
    </div>
  );
}
