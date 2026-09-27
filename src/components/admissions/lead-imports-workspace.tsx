"use client";

import { useActionState, useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  AdmissionsDataTable,
  AdmissionsEmptyState,
  AdmissionsSectionCard,
  AdmissionsStatusBadge,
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
    case "FAILED":
    case "CANCELLED":
      return "danger" as const;
    default:
      return "neutral" as const;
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
        return;
      }
      setHeaders(result.headers);
      setMapping(result.suggestedMapping);
    });
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-[var(--issm-muted)]">Bulk lead intake · {roleLabel}</p>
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
      </div>

      {!configured ? (
        <Card>
          <CardHeader>
            <CardTitle>Database is not configured</CardTitle>
            <CardDescription>Connect Supabase before importing leads.</CardDescription>
          </CardHeader>
        </Card>
      ) : null}
      {loadError ? (
        <Card>
          <CardHeader>
            <CardTitle>Unable to load import history</CardTitle>
            <CardDescription>{loadError}</CardDescription>
          </CardHeader>
        </Card>
      ) : null}

      {canManageLeadOps ? (
        <AdmissionsSectionCard
          title="Upload a lead file"
          description="Upload CSV, XLS, or XLSX. Map columns, preview, then confirm. Vendor headers are auto-suggested."
        >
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
            <p className="m-0 mt-1 text-[var(--issm-muted)]">or choose a file</p>
            <div className="mt-3">
              <input
                ref={fileInputRef}
                id="file"
                name="file"
                type="file"
                accept=".csv,.xlsx,.xls"
                className="block w-full text-sm"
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

          {headers.length > 0 ? (
            <div className="mb-4 space-y-2">
              <h4 className="m-0 text-xs font-semibold uppercase text-[var(--issm-muted)]">
                Column mapping
              </h4>
              <div className="grid gap-2">
                {headers.map((header) => (
                  <div
                    key={header}
                    className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 text-sm"
                  >
                    <span className="truncate font-medium">{header}</span>
                    <span className="text-[var(--issm-muted)]">→</span>
                    <select
                      className="h-9 rounded border border-[var(--issm-border)] bg-white px-2 text-sm"
                      value={mapping[header] ?? "ignore"}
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
                          </option>
                        );
                      })}
                    </select>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          <form ref={formRef} action={previewAction} className="flex flex-wrap items-end gap-3">
            <div className="space-y-1">
              <label htmlFor="fixedSource" className="text-xs font-semibold uppercase">
                Fix source (optional)
              </label>
              <select
                id="fixedSource"
                name="fixedSource"
                className="h-10 rounded border border-[var(--issm-border)] bg-white px-3 text-sm"
                defaultValue=""
              >
                <option value="">Use source column from file</option>
                {sources.map((source) => (
                  <option key={source} value={source}>
                    {ADMISSION_LEAD_SOURCE_LABELS[source]}
                  </option>
                ))}
              </select>
            </div>
            <Button type="submit" disabled={previewPending || !file || headers.length === 0}>
              {previewPending ? "Uploading…" : "Preview import"}
            </Button>
            {previewResult && !previewResult.ok ? (
              <p className="w-full text-sm text-red-700" role="alert">
                {previewResult.message}
              </p>
            ) : null}
            {previewResult?.ok ? (
              <p className="w-full text-sm text-[var(--issm-green)]">{previewResult.message}</p>
            ) : null}
          </form>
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
                  <td className="px-2 py-3">
                    {batch.accepted_rows}/{batch.valid_rows} · dup {batch.duplicate_rows} · inv{" "}
                    {batch.invalid_rows}
                  </td>
                  <td className="px-2 py-3">
                    <AdmissionsStatusBadge
                      label={batch.status}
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
