"use client";

import { useActionState, useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FileSpreadsheet, Upload } from "lucide-react";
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
  ADMISSION_LEAD_IMPORT_ASSIGNMENT_STRATEGIES,
  ADMISSION_LEAD_IMPORT_ASSIGNMENT_STRATEGY_LABELS,
  ADMISSION_LEAD_SOURCE_LABELS,
  admissionLeadSourceLabel,
  type AdmissionImportTargetField,
  type AdmissionLeadImportAssignmentStrategy,
  type AdmissionLeadImportBatch,
  type AdmissionLeadSource,
} from "@/types/admissions";
import type { AdmissionLeadSourceOption } from "@/lib/admissions/lead-source-catalogue";
import type { ImportColumnMapping } from "@/lib/admissions/import-column-mapping";

const BASE = "/admissions/imports";

const STEPS = [
  { key: 1, label: "Upload" },
  { key: 2, label: "Map Columns" },
  { key: 3, label: "Validate & Preview" },
] as const;

function formatBytes(size: number) {
  if (!Number.isFinite(size) || size < 0) return "";
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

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
  staffOptions = [],
  sources,
  canManageLeadOps,
  configured,
  loadError,
  roleLabel,
}: {
  batches: AdmissionLeadImportBatch[];
  staffNamesById: Record<string, string>;
  staffOptions?: Array<{ id: string; full_name: string; email: string }>;
  sources: readonly AdmissionLeadSource[] | readonly AdmissionLeadSourceOption[];
  canManageLeadOps: boolean;
  configured: boolean;
  loadError?: string;
  roleLabel: string;
}) {
  const sourceOptions = sources.map((source) =>
    typeof source === "string"
      ? { code: source, name: ADMISSION_LEAD_SOURCE_LABELS[source] ?? admissionLeadSourceLabel(source) }
      : { code: source.code, name: source.name },
  );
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
  // Explicit strategies: UNASSIGNED | FIXED_STAFF | COUNSELLOR_COLUMN
  const [assignmentStrategy, setAssignmentStrategy] =
    useState<AdmissionLeadImportAssignmentStrategy>("UNASSIGNED");
  const [fixedAssigneeUserId, setFixedAssigneeUserId] = useState("");
  const [staffSearch, setStaffSearch] = useState("");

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

  const filteredStaff = useMemo(() => {
    const q = staffSearch.trim().toLowerCase();
    if (!q) return staffOptions;
    return staffOptions.filter(
      (staff) =>
        staff.full_name.toLowerCase().includes(q) || staff.email.toLowerCase().includes(q),
    );
  }, [staffOptions, staffSearch]);

  const requiredMapped =
    usedTargets.has("student_name") || usedTargets.has("first_name");
  const mobileMapped = usedTargets.has("mobile");
  const assignmentReady =
    assignmentStrategy !== "FIXED_STAFF" || Boolean(fixedAssigneeUserId);
  const selectedAssigneeName =
    staffOptions.find((staff) => staff.id === fixedAssigneeUserId)?.full_name ?? null;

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
            role="button"
            tabIndex={0}
            aria-label="Upload lead sheet. Drag and drop or choose a CSV, XLS, or XLSX file."
            className={`mb-4 cursor-pointer rounded-xl border-2 border-dashed px-4 py-8 text-center outline-none transition focus-visible:ring-2 focus-visible:ring-[var(--issm-brand)] sm:px-8 sm:py-10 ${
              dragActive
                ? "border-[var(--issm-brand)] bg-[var(--issm-brand-soft)] shadow-[inset_0_0_0_1px_var(--issm-brand)]"
                : "border-[var(--issm-brand)]/35 bg-[linear-gradient(180deg,var(--issm-brand-soft)_0%,var(--issm-surface)_55%)] hover:border-[var(--issm-brand)] hover:bg-[var(--issm-brand-soft)]"
            }`}
            onClick={() => {
              if (!inspectPending) fileInputRef.current?.click();
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                if (!inspectPending) fileInputRef.current?.click();
              }
            }}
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
            <input
              ref={fileInputRef}
              id="file"
              name="file"
              type="file"
              accept=".csv,.xlsx,.xls"
              className="sr-only"
              tabIndex={-1}
              onChange={(event) => acceptFile(event.target.files?.[0] ?? null)}
            />

            <span className="mx-auto inline-flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--issm-brand)] text-white shadow-sm">
              <Upload className="h-6 w-6" aria-hidden />
            </span>

            <p className="m-0 mt-4 text-lg font-bold tracking-tight text-[var(--issm-navy)]">
              {dragActive ? "Release to upload your lead sheet" : "Drop your lead list here"}
            </p>
            <p className="mx-auto mt-1.5 max-w-md text-[13px] leading-relaxed text-[var(--issm-muted)]">
              Drag & drop a spreadsheet, or click anywhere in this box to choose a file. We read
              the header row next and guide you to map <strong className="font-semibold text-[var(--issm-ink)]">Name</strong>{" "}
              and <strong className="font-semibold text-[var(--issm-ink)]">Mobile</strong>.
            </p>

            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
              {["CSV", "XLS", "XLSX"].map((format) => (
                <span
                  key={format}
                  className="inline-flex items-center rounded-md border border-[var(--issm-brand)]/25 bg-[var(--issm-surface)] px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide text-[var(--issm-navy)]"
                >
                  {format}
                </span>
              ))}
            </div>

            <div
              className="mt-5 flex flex-wrap items-center justify-center gap-2"
              onClick={(event) => event.stopPropagation()}
              onKeyDown={(event) => event.stopPropagation()}
            >
              <Button
                type="button"
                size="sm"
                disabled={inspectPending}
                onClick={() => fileInputRef.current?.click()}
              >
                Choose file
              </Button>
              <Button asChild size="sm" variant="outline">
                <a href={`${BASE}/template?format=csv`} download>
                  Sample CSV
                </a>
              </Button>
              <Button asChild size="sm" variant="outline">
                <a href={`${BASE}/template?format=xlsx`} download>
                  Sample Excel
                </a>
              </Button>
            </div>

            <ol className="mx-auto mt-6 grid max-w-lg gap-2 text-left sm:grid-cols-3">
              {[
                { n: "1", t: "Upload", d: "CSV / Excel sheet" },
                { n: "2", t: "Map", d: "Name + Mobile" },
                { n: "3", t: "Preview", d: "Validate rows" },
              ].map((item) => (
                <li
                  key={item.n}
                  className="rounded-lg border border-[var(--issm-line)] bg-[var(--issm-surface)]/90 px-3 py-2"
                >
                  <p className="m-0 text-[11px] font-bold uppercase tracking-wide text-[var(--issm-brand)]">
                    Step {item.n}
                  </p>
                  <p className="m-0 mt-0.5 text-[13px] font-semibold text-[var(--issm-ink)]">{item.t}</p>
                  <p className="m-0 text-[11px] text-[var(--issm-muted)]">{item.d}</p>
                </li>
              ))}
            </ol>

            <p className="m-0 mt-4 text-[11px] text-[var(--issm-muted)]">
              Required columns after mapping:{" "}
              <span className="font-semibold text-[var(--issm-ink)]">Name</span> and{" "}
              <span className="font-semibold text-[var(--issm-ink)]">Mobile</span>. Email, programme,
              and counsellor are optional.
            </p>

            {file ? (
              <div
                className="mx-auto mt-5 flex max-w-md items-start gap-3 rounded-lg border border-[var(--issm-line)] bg-[var(--issm-surface)] px-3 py-2.5 text-left shadow-sm"
                onClick={(event) => event.stopPropagation()}
                onKeyDown={(event) => event.stopPropagation()}
              >
                <span className="mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-[var(--issm-brand-soft)] text-[var(--issm-brand)]">
                  <FileSpreadsheet className="h-4 w-4" aria-hidden />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="m-0 truncate text-[13px] font-semibold text-[var(--issm-ink)]">
                    {file.name}
                  </p>
                  <p className="m-0 mt-0.5 text-[11px] text-[var(--issm-muted)]">
                    {formatBytes(file.size)}
                    {inspectPending
                      ? " · Reading headers…"
                      : headers.length > 0
                        ? ` · ${headers.length} column${headers.length === 1 ? "" : "s"} found`
                        : ""}
                  </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={inspectPending}
                  onClick={() => {
                    setFile(null);
                    setHeaders([]);
                    setMapping({});
                    setInspectError(null);
                    setStep(1);
                    if (fileInputRef.current) fileInputRef.current.value = "";
                  }}
                >
                  Clear
                </Button>
              </div>
            ) : null}

            {inspectError ? (
              <p className="m-0 mt-3 text-xs text-red-700" role="alert">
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
                Mandatory: Name and Mobile Number. All other fields are optional for college uploads.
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
                  Map Name and Mobile Number before continuing.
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
              <input type="hidden" name="assignmentStrategy" value={assignmentStrategy} />
              <input
                type="hidden"
                name="fixedAssigneeUserId"
                value={assignmentStrategy === "FIXED_STAFF" ? fixedAssigneeUserId : ""}
              />
              <div className="grid gap-3 sm:grid-cols-2">
                <AdmissionsField
                  id="fixedSource"
                  label="Lead Source"
                  help="Apply one approved source to all rows, or leave blank to use the mapped source column."
                >
                  <select
                    id="fixedSource"
                    name="fixedSource"
                    className={admissionsControlClassName}
                    defaultValue=""
                  >
                    <option value="">Use source column from file</option>
                    {sourceOptions.map((source) => (
                      <option key={source.code} value={source.code}>
                        {source.name}
                      </option>
                    ))}
                  </select>
                </AdmissionsField>
                <AdmissionsField
                  id="assignmentStrategy"
                  label="Assign imported leads"
                  help="Only one strategy applies. Affects newly created leads only — never existing owners."
                >
                  <fieldset className="m-0 space-y-2 rounded-lg border border-[var(--issm-line)] p-3">
                    <legend className="sr-only">Assignment strategy</legend>
                    {ADMISSION_LEAD_IMPORT_ASSIGNMENT_STRATEGIES.map((strategy) => (
                      <label
                        key={strategy}
                        className="flex cursor-pointer items-start gap-2 text-sm text-[var(--issm-ink)]"
                      >
                        <input
                          type="radio"
                          name="assignmentStrategyChoice"
                          className="mt-1"
                          checked={assignmentStrategy === strategy}
                          onChange={() => {
                            setAssignmentStrategy(strategy);
                            if (strategy !== "FIXED_STAFF") setFixedAssigneeUserId("");
                          }}
                        />
                        <span>{ADMISSION_LEAD_IMPORT_ASSIGNMENT_STRATEGY_LABELS[strategy]}</span>
                      </label>
                    ))}
                  </fieldset>
                </AdmissionsField>
              </div>

              {assignmentStrategy === "FIXED_STAFF" ? (
                <div className="space-y-2 rounded-lg border border-[var(--issm-line)] bg-[var(--issm-bg)] p-3">
                  <AdmissionsField id="staffSearch" label="Assign all valid leads to">
                    <input
                      id="staffSearch"
                      value={staffSearch}
                      onChange={(event) => setStaffSearch(event.target.value)}
                      placeholder="Search team member…"
                      className={admissionsControlClassName}
                      autoComplete="off"
                    />
                  </AdmissionsField>
                  <div className="max-h-48 space-y-1 overflow-y-auto">
                    {filteredStaff.length === 0 ? (
                      <p className="m-0 px-1 py-2 text-xs text-[var(--issm-muted)]">No matching staff.</p>
                    ) : (
                      filteredStaff.map((staff) => (
                        <label
                          key={staff.id}
                          className={
                            fixedAssigneeUserId === staff.id
                              ? "flex cursor-pointer items-center gap-2 rounded-md bg-[var(--issm-brand-soft)] px-2 py-2 text-sm"
                              : "flex cursor-pointer items-center gap-2 rounded-md px-2 py-2 text-sm hover:bg-white"
                          }
                        >
                          <input
                            type="radio"
                            name="fixedAssigneeChoice"
                            checked={fixedAssigneeUserId === staff.id}
                            onChange={() => setFixedAssigneeUserId(staff.id)}
                          />
                          <span className="min-w-0">
                            <span className="block truncate font-semibold">{staff.full_name}</span>
                            <span className="block truncate text-[11px] text-[var(--issm-muted)]">
                              {staff.email}
                            </span>
                          </span>
                        </label>
                      ))
                    )}
                  </div>
                  {selectedAssigneeName ? (
                    <p className="m-0 text-xs text-[var(--issm-muted)]">
                      Assignment preview: <strong className="text-[var(--issm-ink)]">{selectedAssigneeName}</strong>
                    </p>
                  ) : null}
                </div>
              ) : (
                <p className="m-0 text-xs text-[var(--issm-muted)]">
                  Assignment:{" "}
                  <strong className="text-[var(--issm-ink)]">
                    {ADMISSION_LEAD_IMPORT_ASSIGNMENT_STRATEGY_LABELS[assignmentStrategy]}
                  </strong>
                </p>
              )}

              <div className="flex flex-wrap gap-2">
                <Button type="button" size="sm" variant="outline" onClick={() => setStep(2)}>
                  Back
                </Button>
                <Button
                  type="submit"
                  disabled={
                    previewPending || !file || headers.length === 0 || !assignmentReady
                  }
                >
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
