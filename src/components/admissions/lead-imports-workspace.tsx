"use client";
import { formatDisplayDateTime } from "@/lib/datetime/display-format";
import { useAcademicToast } from "@/components/academic/academic-toast";

import { useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FileSpreadsheet, Upload } from "lucide-react";
import { LeadImportStepper } from "@/components/admissions/lead-import-stepper";
import { LeadImportDeleteDialog } from "@/components/admissions/lead-import-delete-dialog";
import { Button } from "@/components/ui/button";
import {
  AdmissionsBackButton,
  AdmissionsDataTable,
  AdmissionsEmptyState,
  AdmissionsErrorState,
  AdmissionsField,
  AdmissionsPageHeader,
  AdmissionsProgressLoader,
  AdmissionsSectionCard,
  AdmissionsStatusBadge,
  admissionsControlClassName,
} from "@/components/admissions/ui";
import { inspectLeadImportFileLocally } from "@/lib/admissions/lead-import-local-inspect";
import {
  ADMISSIONS_IMPORT_DIRECT_UPLOAD_MAX_BYTES,
  ADMISSIONS_IMPORT_FILE_MAX_ROWS,
  admissionsImportFileMaxMbLabel,
} from "@/lib/imports/import-file-limits";
import {
  beginUploadTask,
  finishUploadTask,
  updateUploadTask,
  uploadPercent,
} from "@/lib/uploads/upload-progress";
import { uploadWithProgress } from "@/lib/uploads/xhr-form-upload";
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
import { cn } from "@/lib/utils";

const BASE = "/admissions/imports";

function formatDateTime(value: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return formatDisplayDateTime(date);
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

function uploadFileToSignedUrl(
  signedUrl: string,
  file: File,
  taskId: string,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", signedUrl, true);
    xhr.setRequestHeader("Content-Type", file.type || "application/octet-stream");
    xhr.upload.onprogress = (event) => {
      const total = event.lengthComputable && event.total > 0 ? event.total : file.size;
      const percent = uploadPercent(event.loaded, total);
      updateUploadTask(taskId, {
        loaded: event.loaded,
        total,
        percent,
        phase: percent != null && percent >= 100 ? "processing" : "uploading",
      });
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        updateUploadTask(taskId, {
          loaded: file.size,
          total: file.size,
          percent: 100,
          phase: "processing",
          canCancel: false,
        });
        resolve();
      } else {
        reject(new Error(`Storage upload failed (${xhr.status})`));
      }
    };
    xhr.onerror = () => reject(new Error("Network error during file upload."));
    xhr.onabort = () => reject(new Error("Upload cancelled."));
    xhr.send(file);
  });
}

export function AdmissionsLeadImportsWorkspace({
  batches,
  staffNamesById,
  staffOptions = [],
  sources,
  canManageLeadOps,
  canBulkImportLeads = false,
  canAssignLeads = false,
  canDeleteHistory,
  configured,
  loadError,
  roleLabel,
  currentUserName = null,
  initialView = "new",
}: {
  batches: AdmissionLeadImportBatch[];
  staffNamesById: Record<string, string>;
  staffOptions?: Array<{ id: string; full_name: string; email: string }>;
  sources: readonly AdmissionLeadSource[] | readonly AdmissionLeadSourceOption[];
  canManageLeadOps: boolean;
  /** Lead Ops or scoped bulk_lead_import capability. */
  canBulkImportLeads?: boolean;
  /** FIXED_STAFF / COUNSELLOR_COLUMN — Admin / GSA only. */
  canAssignLeads?: boolean;
  canDeleteHistory: boolean;
  configured: boolean;
  loadError?: string;
  roleLabel: string;
  /** Display name for scoped counsellor importers (forced self-assign). */
  currentUserName?: string | null;
  initialView?: "new" | "history";
}) {
  const sourceOptions = sources.map((source) =>
    typeof source === "string"
      ? { code: source, name: ADMISSION_LEAD_SOURCE_LABELS[source] ?? admissionLeadSourceLabel(source) }
      : { code: source.code, name: source.name },
  );
  const router = useRouter();
  const toast = useAcademicToast();
  const [selected, setSelected] = useState<string[]>([]);
  const [deleting, setDeleting] = useState<string[]>([]);
  const eligibleIds = canDeleteHistory
    ? batches.filter((batch) => batch.status !== "IMPORTING").map((batch) => batch.id)
    : [];
  const selectedIds = eligibleIds.filter((id) => selected.includes(id));
  const allSelected = eligibleIds.length > 0 && selectedIds.length === eligibleIds.length;
  const formRef = useRef<HTMLFormElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [headers, setHeaders] = useState<string[]>([]);
  const [mapping, setMapping] = useState<ImportColumnMapping>({});
  const [localRowCount, setLocalRowCount] = useState(0);
  const [dragActive, setDragActive] = useState(false);
  const [inspectError, setInspectError] = useState<string | null>(null);
  const [inspectPending, startInspect] = useTransition();
  const [previewPending, setPreviewPending] = useState(false);
  const [previewPhase, setPreviewPhase] = useState<"idle" | "uploading" | "validating">("idle");
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [view, setView] = useState<"new" | "history">(initialView);
  const [discardOptional, setDiscardOptional] = useState(false);
  const [step, setStep] = useState<1 | 2 | 3>(1);
  // Explicit strategies: UNASSIGNED | FIXED_STAFF | COUNSELLOR_COLUMN
  const [assignmentStrategy, setAssignmentStrategy] =
    useState<AdmissionLeadImportAssignmentStrategy>("UNASSIGNED");
  const [fixedAssigneeUserId, setFixedAssigneeUserId] = useState("");
  const [staffSearch, setStaffSearch] = useState("");
  const [fixedSource, setFixedSource] = useState("");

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
  const unmappedCollegeFields = [
    !usedTargets.has("college_name") ? "College Name" : null,
    !usedTargets.has("college_degree") ? "Department / Degree" : null,
  ].filter((field): field is string => field !== null);
  // Capability-only importers (counsellors) never choose assignment — server forces self.
  const scopedSelfAssignImporter = canBulkImportLeads && !canAssignLeads;
  const assignmentReady =
    scopedSelfAssignImporter ||
    assignmentStrategy !== "FIXED_STAFF" ||
    Boolean(fixedAssigneeUserId);
  const selectedAssigneeName =
    staffOptions.find((staff) => staff.id === fixedAssigneeUserId)?.full_name ?? null;
  const selfAssignLabel = currentUserName?.trim() || "you";
  const mappedCount = [...usedTargets].filter((value) => value !== "ignore").length;

  function acceptFile(next: File | null) {
    if (!next) return;
    setFile(next);
    setInspectError(null);
    setPreviewError(null);
    setLocalRowCount(0);
    // Local header inspect — no network round-trip; preview uploads once with progress.
    startInspect(async () => {
      try {
        const result = await inspectLeadImportFileLocally(next);
        if (result.headers.length === 0) {
          setInspectError("No column headers found in this file.");
          setHeaders([]);
          setMapping({});
          setStep(1);
          return;
        }
        setHeaders(result.headers);
        setMapping(result.suggestedMapping);
        setLocalRowCount(result.totalRows);
        setStep(2);
      } catch (error) {
        setInspectError(error instanceof Error ? error.message : "Could not read this file.");
        setHeaders([]);
        setMapping({});
        setLocalRowCount(0);
        setStep(1);
      }
    });
  }

  async function submitPreview(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file || headers.length === 0 || previewPending || !assignmentReady) return;
    setPreviewError(null);
    setPreviewPending(true);
    setPreviewPhase("uploading");
    let stagingTaskId: string | null = null;
    try {
      let response: Response;
      if (file.size > ADMISSIONS_IMPORT_DIRECT_UPLOAD_MAX_BYTES) {
        stagingTaskId = beginUploadTask([{ name: file.name, size: file.size }], null);
        const initResponse = await fetch("/api/admissions/imports/upload-url", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            fileName: file.name,
            fileSize: file.size,
            contentType: file.type || null,
          }),
        });
        const initData = (await initResponse.json()) as {
          ok: boolean;
          message?: string;
          signedUrl?: string;
          storagePath?: string;
        };
        if (!initResponse.ok || !initData.ok || !initData.signedUrl || !initData.storagePath) {
          const msg = initData.message || "Could not initialize large-file upload.";
          finishUploadTask(stagingTaskId, "failed", msg);
          setPreviewError(msg);
          toast.error(msg);
          return;
        }

        await uploadFileToSignedUrl(initData.signedUrl, file, stagingTaskId);
        setPreviewPhase("validating");

        response = await fetch("/api/admissions/imports/preview", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            storagePath: initData.storagePath,
            fileName: file.name,
            contentType: file.type || null,
            columnMapping: mapping,
            // Server forces FIXED_STAFF→self for scoped counsellor importers.
            assignmentStrategy: scopedSelfAssignImporter ? "FIXED_STAFF" : assignmentStrategy,
            fixedAssigneeUserId:
              scopedSelfAssignImporter
                ? ""
                : assignmentStrategy === "FIXED_STAFF"
                  ? fixedAssigneeUserId
                  : "",
            fixedSource: fixedSource || null,
            discardOptionalWarnings: discardOptional,
          }),
        });
      } else {
        const formData = new FormData();
        formData.set("file", file);
        formData.set("columnMappingJson", JSON.stringify(mapping));
        formData.set(
          "assignmentStrategy",
          scopedSelfAssignImporter ? "FIXED_STAFF" : assignmentStrategy,
        );
        formData.set(
          "fixedAssigneeUserId",
          scopedSelfAssignImporter
            ? ""
            : assignmentStrategy === "FIXED_STAFF"
              ? fixedAssigneeUserId
              : "",
        );
        if (fixedSource) formData.set("fixedSource", fixedSource);
        if (discardOptional) formData.set("discardOptionalWarnings", "true");

        response = await uploadWithProgress("/api/admissions/imports/preview", formData);
        setPreviewPhase("validating");
      }

      const result = (await response.json().catch(() => null)) as {
        ok: boolean;
        message: string;
        batchId?: string;
      } | null;
      if (!response.ok || !result?.ok || !result.batchId) {
        const msg = result?.message || (response.status >= 500 ? "The server could not finish validating the file. No leads were created. Please re-upload." : "The file could not be validated. Please check the file and retry.");
        if (stagingTaskId) finishUploadTask(stagingTaskId, "failed", msg);
        setPreviewError(msg);
        toast.error(msg);
        return;
      }
      if (stagingTaskId) finishUploadTask(stagingTaskId, "completed");
      toast.success(result.message);
      formRef.current?.reset();
      setFile(null);
      setHeaders([]);
      setMapping({});
      setLocalRowCount(0);
      setStep(1);
      setDiscardOptional(false);
      router.push(`${BASE}/${result.batchId}`);
    } catch {
      const msg = "Upload failed. Check your connection and try again.";
      if (stagingTaskId) finishUploadTask(stagingTaskId, "failed", msg);
      setPreviewError(msg);
      toast.error(msg);
    } finally {
      setPreviewPending(false);
      setPreviewPhase("idle");
    }
  }

  return (
    <div className="space-y-5">
      <AdmissionsPageHeader
        title="Import Leads"
        description={`Add new leads from a spreadsheet · ${roleLabel}`}
        leading={<AdmissionsBackButton fallbackHref="/admissions/leads" />}
        actions={view === "new" && (canBulkImportLeads || canManageLeadOps) ? (
          <div className="flex flex-wrap gap-2">
            <Button asChild size="sm" variant="outline">
              <a href={`${BASE}/template?format=csv`} download>
                Download Sample CSV
              </a>
            </Button>
            <Button asChild size="sm" variant="outline">
              <a href={`${BASE}/template?format=xlsx`} download>
                Download Sample Excel
              </a>
            </Button>
          </div>
        ) : undefined}
      />

      {!configured ? (
        <AdmissionsEmptyState
          title="This page is unavailable"
          description="This page cannot be loaded right now. Try again later or contact your administrator."
        />
      ) : null}
      {(view === "history" || !(canBulkImportLeads || canManageLeadOps)) && loadError ? (
        <AdmissionsErrorState title="Unable to load import history" description={loadError} />
      ) : null}

      {(canBulkImportLeads || canManageLeadOps) ? (
        <div className="flex gap-1 border-b border-[var(--issm-line)]" aria-label="Import views">
          {(["new", "history"] as const).map((item) => (
            <button key={item} type="button" aria-pressed={view === item} disabled={previewPending || inspectPending} onClick={() => setView(item)} className={cn("border-b-2 px-4 py-2.5 text-sm font-semibold", view === item ? "border-[var(--issm-navy)] text-[var(--issm-ink)]" : "border-transparent text-[var(--issm-muted)]")}>{item === "new" ? "New import" : "Import history"}</button>
          ))}
        </div>
      ) : null}
      {(canBulkImportLeads || canManageLeadOps) && view === "new" ? (
        <AdmissionsSectionCard title={step === 1 ? "Upload spreadsheet" : step === 2 ? "Match spreadsheet columns" : "Import settings"}>
          <div className="mb-5"><LeadImportStepper current={step} /></div>

          {/* STEP 1 — Upload */}
          {(step === 1 || headers.length === 0) && (
            <div
              className={cn(
                "rounded-[12px] border border-dashed px-5 py-10 text-center transition",
                dragActive
                  ? "border-[var(--issm-blue)] bg-[var(--issm-info-soft)]"
                  : "border-[var(--issm-line)] bg-[var(--issm-bg)]",
              )}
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
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[var(--issm-surface)] text-[var(--issm-navy)] shadow-sm">
                <Upload className="h-5 w-5" aria-hidden />
              </div>
              <p className="m-0 mt-4 text-[15px] font-semibold text-[var(--issm-ink)]">
                Drag & drop CSV / XLS / XLSX here
              </p>
              <p className="m-0 mt-1 text-[13px] text-[var(--issm-muted)]">
                Or choose a file. Up to{" "}
                {ADMISSIONS_IMPORT_FILE_MAX_ROWS.toLocaleString()} rows /{" "}
                {admissionsImportFileMaxMbLabel()} per file.
              </p>
              <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
                <Button
                  type="button"
                  size="sm"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={inspectPending}
                >
                  Choose file
                </Button>
                <input
                  ref={fileInputRef}
                  id="file"
                  name="file"
                  type="file"
                  accept=".csv,.xlsx,.xls"
                  className="sr-only"
                  onChange={(event) => acceptFile(event.target.files?.[0] ?? null)}
                />
                <span className="inline-flex items-center gap-1.5 text-[12px] text-[var(--issm-muted)]">
                  <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden />
                  CSV, XLS, XLSX
                </span>
              </div>
              {file ? (
                <p className="m-0 mt-4 inline-flex max-w-full items-center gap-2 rounded-full border border-[var(--issm-line)] bg-[var(--issm-surface)] px-3 py-1.5 text-[12px] font-medium text-[var(--issm-ink)]">
                  Selected: <span className="truncate">{file.name}</span>
                </p>
              ) : null}
              {inspectPending ? (
                <AdmissionsProgressLoader
                  label="Reading headers…"
                  detail="Checking spreadsheet columns."
                  className="mt-4 py-4"
                />
              ) : null}
              {inspectError ? (
                <p className="m-0 mt-3 text-[13px] text-[var(--issm-danger)]" role="alert">
                  {inspectError}
                </p>
              ) : null}
            </div>
          )}

          {/* STEP 2 — Column mapping */}
          {headers.length > 0 && step === 2 ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-end justify-between gap-2">
                <div>
                  <h4 className="m-0 text-[13px] font-bold uppercase tracking-wide text-[var(--issm-navy)]">
                    Column mapping
                  </h4>
                  <p className="m-0 mt-1 text-[13px] text-[var(--issm-muted)]">
                    Mandatory: Name and Mobile Number. All other fields are optional for college uploads.
                  </p>
                </div>
                <p className="m-0 text-[12px] font-semibold text-[var(--issm-muted)]">
                  {mappedCount} mapped · {headers.length} columns
                </p>
              </div>

              {unmappedCollegeFields.length > 0 ? (
                <p className="m-0 rounded-lg border border-[var(--issm-line)] bg-[var(--issm-bg)] px-3 py-2 text-[13px] text-[var(--issm-muted)]" role="status">
                  <strong className="text-[var(--issm-ink)]">Not mapped: {unmappedCollegeFields.join(", ")}.</strong>{" "}
                  Map matching file columns or add them to your spreadsheet and upload it again. These fields are optional.
                </p>
              ) : null}

              <div className="overflow-hidden rounded-[12px] border border-[var(--issm-line)]">
                <div className="hidden grid-cols-[minmax(0,1.1fr)_auto_minmax(0,1.2fr)] gap-3 border-b border-[var(--issm-line)] bg-[var(--issm-bg)] px-3 py-2 text-[11px] font-semibold uppercase tracking-wide text-[var(--issm-muted)] sm:grid">
                  <span>File column</span>
                  <span />
                  <span>ISSM field</span>
                </div>
                <div className="divide-y divide-[var(--issm-line)]">
                  {headers.map((header) => {
                    const mapped = mapping[header] ?? "ignore";
                    const requiredHint =
                      mapped === "student_name" ||
                      mapped === "first_name" ||
                      mapped === "mobile";
                    return (
                      <div
                        key={header}
                        className="grid grid-cols-1 items-center gap-2 px-3 py-3 text-sm sm:grid-cols-[minmax(0,1.1fr)_auto_minmax(0,1.2fr)] sm:gap-3"
                      >
                        <span className="truncate font-medium text-[var(--issm-ink)]">
                          {header}
                          {requiredHint ? (
                            <span className="ml-1 text-[10px] text-[var(--issm-brand)]">*</span>
                          ) : null}
                        </span>
                        <span className="hidden text-[var(--issm-muted)] sm:inline" aria-hidden>
                          →
                        </span>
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
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button type="button" size="sm" variant="outline" onClick={() => setStep(1)}>
                  Back
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={!requiredMapped || !mobileMapped}
                  onClick={() => setStep(3)}
                >
                  Continue to settings
                </Button>
                {!requiredMapped || !mobileMapped ? (
                  <p className="m-0 text-[12px] text-[var(--issm-amber)]" role="status">
                    Map Name and Mobile Number before continuing.
                  </p>
                ) : null}
              </div>
            </div>
          ) : null}

          {/* STEP 3 — Validate & preview (creates batch + opens detail) */}
          {step >= 3 && headers.length > 0 ? (
            <form
              data-issm-confirm="save"
              ref={formRef}
              onSubmit={(event) => {
                void submitPreview(event);
              }}
              className="space-y-4"
            >
              <div className="rounded-[12px] border border-[var(--issm-line)] bg-[var(--issm-bg)] px-4 py-3">
                <p className="m-0 text-[13px] text-[var(--issm-ink)]">
                  <span className="font-semibold">{file?.name ?? "Selected file"}</span>
                  <span className="text-[var(--issm-muted)]">
                    {" "}
                    · {headers.length} columns · {mappedCount} mapped
                    {localRowCount > 0
                      ? ` · ${localRowCount.toLocaleString()} data row${localRowCount === 1 ? "" : "s"}`
                      : ""}
                  </span>
                </p>
                <p className="m-0 mt-1 text-[12px] text-[var(--issm-muted)]">
                  Existing leads will not be overwritten. Limit{" "}
                  {ADMISSIONS_IMPORT_FILE_MAX_ROWS.toLocaleString()} rows /{" "}
                  {admissionsImportFileMaxMbLabel()}.
                </p>
              </div>

              <div className="grid gap-4 lg:grid-cols-2">
                <AdmissionsField
                  id="fixedSource"
                  label="Lead Source"
                  help="Apply one approved source to all rows, or leave blank to use the mapped source column."
                >
                  <select
                    id="fixedSource"
                    name="fixedSource"
                    className={admissionsControlClassName}
                    value={fixedSource}
                    onChange={(event) => setFixedSource(event.target.value)}
                  >
                    <option value="">Use source column from file</option>
                    {sourceOptions.map((source) => (
                      <option key={source.code} value={source.code}>
                        {source.name}
                      </option>
                    ))}
                  </select>
                </AdmissionsField>
                {scopedSelfAssignImporter ? (
                  <AdmissionsField
                    id="assignmentStrategy"
                    label="Assignment"
                    help="New leads from your import are assigned to you. Admins can still see them."
                  >
                    <div className="rounded-[10px] border border-[var(--issm-line)] bg-[var(--issm-brand-soft)] px-3 py-3 text-sm text-[var(--issm-ink)]">
                      Assigned to <strong>{selfAssignLabel}</strong>
                      <p className="m-0 mt-1 text-xs text-[var(--issm-muted)]">
                        Leave unassigned / reassign options are only available to Admissions Admin and Manager.
                      </p>
                    </div>
                  </AdmissionsField>
                ) : (
                  <AdmissionsField
                    id="assignmentStrategy"
                    label="Assign imported leads"
                    help="Only one strategy applies. Affects newly created leads only — never existing owners."
                  >
                    <fieldset className="m-0 space-y-2 rounded-[10px] border border-[var(--issm-line)] bg-[var(--issm-surface)] p-3">
                      <legend className="sr-only">Assignment strategy</legend>
                      {(canAssignLeads
                        ? ADMISSION_LEAD_IMPORT_ASSIGNMENT_STRATEGIES
                        : (["UNASSIGNED"] as const)
                      ).map((strategy) => (
                        <label
                          key={strategy}
                          className={cn(
                            "flex cursor-pointer items-start gap-2.5 rounded-[8px] px-2 py-2 text-sm text-[var(--issm-ink)]",
                            assignmentStrategy === strategy && "bg-[var(--issm-brand-soft)]",
                          )}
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
                )}
              </div>

              {scopedSelfAssignImporter ? null : assignmentStrategy === "FIXED_STAFF" ? (
                <div className="space-y-2 rounded-[12px] border border-[var(--issm-line)] bg-[var(--issm-bg)] p-3">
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
                  <div className="max-h-48 space-y-1 overflow-y-auto rounded-[10px] border border-[var(--issm-line)] bg-[var(--issm-surface)] p-1">
                    {filteredStaff.length === 0 ? (
                      <p className="m-0 px-2 py-3 text-xs text-[var(--issm-muted)]">No matching staff.</p>
                    ) : (
                      filteredStaff.map((staff) => (
                        <label
                          key={staff.id}
                          className={cn(
                            "flex cursor-pointer items-center gap-2 rounded-[8px] px-2 py-2 text-sm",
                            fixedAssigneeUserId === staff.id
                              ? "bg-[var(--issm-brand-soft)]"
                              : "hover:bg-[var(--issm-bg)]",
                          )}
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
                      Assignment preview:{" "}
                      <strong className="text-[var(--issm-ink)]">{selectedAssigneeName}</strong>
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

              <div className="rounded-xl border border-[var(--issm-line)] bg-[var(--issm-surface)] p-4">
                <label className="flex cursor-pointer items-start gap-3 text-sm font-medium text-[var(--issm-ink)]">
                  <input type="checkbox" checked={discardOptional} disabled={previewPending} onChange={(event) => setDiscardOptional(event.target.checked)} className="mt-1" />
                  <span>Automatically clear invalid optional values
                    <span className="mt-1 block text-xs font-normal leading-relaxed text-[var(--issm-muted)]">
                      Faster review. Keep valid values; clear unmatched programme, offering, email or counsellor values and use the default source when needed. When assigning from the counsellor column, unmatched counsellors remain unassigned. Missing names or invalid mobile numbers are still excluded. Review the final counts before creating leads.
                    </span>
                  </span>
                </label>
              </div>
              <div className="flex flex-wrap gap-2 border-t border-[var(--issm-line)] pt-4">
                <Button type="button" size="sm" variant="outline" onClick={() => setStep(2)}>
                  Back
                </Button>
                <Button
                  type="submit"
                  disabled={
                    previewPending || !file || headers.length === 0 || !assignmentReady
                  }
                  loading={previewPending}
                  loadingLabel={
                    previewPhase === "uploading" ? "Uploading / validating…" : "Validating…"
                  }
                >
                  Validate file
                </Button>
              </div>
              {previewPending ? (
                <AdmissionsProgressLoader
                  label={
                    previewPhase === "uploading"
                      ? "Uploading file…"
                      : "Validating import…"
                  }
                  detail={
                    previewPhase === "uploading"
                      ? "The file is being transferred or validated. No leads are created until you confirm."
                      : "Checking names, mobile numbers, duplicates and optional values. No leads are created yet."
                  }
                  className="py-4"
                />
              ) : null}
              {previewError ? (
                <p className="m-0 text-sm text-[var(--issm-danger)]" role="alert">
                  {previewError}
                </p>
              ) : null}
            </form>
          ) : null}
        </AdmissionsSectionCard>
      ) : !(canBulkImportLeads || canManageLeadOps) ? (
        <AdmissionsEmptyState
          title="Import requires bulk-import access"
          description="Ask an Admissions Admin to grant bulk lead import, or sign in as Admin / Manager."
        />
      ) : null}

      {(view === "history" || !(canBulkImportLeads || canManageLeadOps)) ? (
      <AdmissionsSectionCard
        id="import-history"
        title="Import history"
        description={
          canManageLeadOps
            ? "Recent bulk intake batches"
            : "Your recent uploads (last 50). Open a batch to continue or review results."
        }
        actions={eligibleIds.length > 0 ? (
          <Button
            type="button" size="sm" variant="destructive"
            disabled={selectedIds.length === 0}
            onClick={() => setDeleting(selectedIds)}
          >
            Delete Selected{selectedIds.length > 0 ? ` (${selectedIds.length})` : ""}
          </Button>
        ) : undefined}
      >
        {batches.length === 0 ? (
          <AdmissionsEmptyState
            title="No import batches yet"
            description="Upload a sample CSV or Excel file to create the first batch."
          />
        ) : (
          <AdmissionsDataTable>
            <thead className="border-b border-[var(--issm-line)] text-[11px] uppercase tracking-wide text-[var(--issm-muted)]">
              <tr>
                {canDeleteHistory ? (
                  <th className="px-2 py-2">
                    <input
                      type="checkbox" aria-label="Select all eligible import batches"
                      disabled={eligibleIds.length === 0} checked={allSelected}
                      onChange={() => setSelected(allSelected ? [] : eligibleIds)}
                    />
                  </th>
                ) : null}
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
                  {canDeleteHistory ? (
                    <td className="px-2 py-3">
                      {eligibleIds.includes(batch.id) ? (
                        <input
                          type="checkbox" aria-label={`Select ${batch.source_filename}`}
                          checked={selectedIds.includes(batch.id)}
                          onChange={(event) => {
                            const checked = event.target.checked;
                            setSelected((ids) => checked ? [...ids, batch.id] : ids.filter((id) => id !== batch.id));
                          }}
                        />
                      ) : null}
                    </td>
                  ) : null}
                  <td className="px-2 py-3 font-medium text-[var(--issm-ink)]">
                    {batch.source_filename}
                  </td>
                  <td className="px-2 py-3">{formatDateTime(batch.uploaded_at)}</td>
                  <td className="px-2 py-3">
                    {staffNamesById[batch.uploaded_by ?? ""] ?? batch.uploaded_by?.slice(0, 8) ?? "—"}
                  </td>
                  <td className="px-2 py-3 tabular-nums">{batch.total_rows}</td>
                  <td className="hidden px-2 py-3 tabular-nums md:table-cell">
                    {batch.accepted_rows}
                  </td>
                  <td className="hidden px-2 py-3 tabular-nums md:table-cell">
                    {batch.duplicate_rows}
                  </td>
                  <td className="hidden px-2 py-3 tabular-nums lg:table-cell">
                    {batch.invalid_rows + batch.failed_rows}
                  </td>
                  <td className="px-2 py-3">
                    <AdmissionsStatusBadge
                      label={batchStatusLabel(batch.status)}
                      tone={toneForBatchStatus(batch.status)}
                    />
                  </td>
                  <td className="px-2 py-3">
                    <div className="flex gap-2">
                      <Button asChild size="sm" variant="outline">
                        <Link href={`${BASE}/${batch.id}`}>Open</Link>
                      </Button>
                      {eligibleIds.includes(batch.id) ? (
                        <Button
                          type="button" size="sm" variant="destructive"
                          aria-label={`Delete ${batch.source_filename}`}
                          onClick={() => setDeleting([batch.id])}
                        >
                          Delete
                        </Button>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </AdmissionsDataTable>
        )}
      </AdmissionsSectionCard>
      ) : null}
      {canDeleteHistory && deleting.length > 0 ? (
        <LeadImportDeleteDialog
          batchIds={deleting}
          onClose={() => setDeleting([])}
          onDeleted={() => {
            setSelected((ids) => ids.filter((id) => !deleting.includes(id)));
            setDeleting([]);
            router.refresh();
          }}
        />
      ) : null}
    </div>
  );
}
