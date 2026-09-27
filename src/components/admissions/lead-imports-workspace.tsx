"use client";

import { useActionState, useRef } from "react";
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
  previewLeadImportAction,
  type AdmissionsLeadImportActionResult,
} from "@/server/actions/admissions-lead-import";
import {
  ADMISSION_LEAD_SOURCE_LABELS,
  type AdmissionLeadImportBatch,
  type AdmissionLeadSource,
} from "@/types/admissions";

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

function shortId(id: string | null) {
  if (!id) return "—";
  return id.slice(0, 8);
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

  const [previewResult, previewAction, previewPending] = useActionState(
    async (_prev: AdmissionsLeadImportActionResult | null, formData: FormData) => {
      const result = await previewLeadImportAction(formData);
      if (result.ok && result.batchId) {
        formRef.current?.reset();
        router.push(`${BASE}/${result.batchId}`);
      }
      return result;
    },
    null,
  );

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
          description="Upload a CSV, XLS, or XLSX using the sample template. Vendor column aliases (Name/Phone/Email ID/Course/Source Name) are mapped automatically. You will review and confirm results before leads are created."
        >
          <form
            ref={formRef}
            action={previewAction}
            className="flex flex-wrap items-end gap-3"
          >
            <div className="space-y-1">
              <label htmlFor="file" className="text-xs font-semibold uppercase">
                File
              </label>
              <input
                id="file"
                name="file"
                type="file"
                accept=".csv,.xlsx,.xls"
                required
                className="block text-sm"
              />
            </div>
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
            <Button type="submit" disabled={previewPending}>
              {previewPending ? "Uploading…" : "Preview import"}
            </Button>
            {previewResult && !previewResult.ok ? (
              <p className="w-full text-sm text-red-700" role="alert">
                {previewResult.message}
              </p>
            ) : null}
            {previewResult && previewResult.ok ? (
              <p className="w-full text-sm text-[var(--issm-green)]">{previewResult.message}</p>
            ) : null}
          </form>
        </AdmissionsSectionCard>
      ) : (
        <p className="rounded border border-dashed border-[var(--issm-line)] bg-[var(--issm-bg)] px-3 py-2 text-sm text-[var(--issm-muted)]">
          Only lead-ops managers can upload lead import files. You can review import history below.
        </p>
      )}

      <AdmissionsSectionCard title="Import history" description={`${batches.length} batch(es)`}>
        {batches.length === 0 ? (
          <AdmissionsEmptyState
            title="No import batches yet"
            description="Uploaded lead files will appear here for review and confirmation."
          />
        ) : (
          <AdmissionsDataTable>
            <thead className="border-b border-[var(--issm-line)] text-[11px] uppercase tracking-wide text-[var(--issm-muted)]">
              <tr>
                <th className="px-2 py-2 font-semibold">File</th>
                <th className="px-2 py-2 font-semibold">Uploaded By</th>
                <th className="px-2 py-2 font-semibold">Date</th>
                <th className="px-2 py-2 font-semibold">Source</th>
                <th className="px-2 py-2 font-semibold">Total</th>
                <th className="px-2 py-2 font-semibold">Imported / Accepted</th>
                <th className="px-2 py-2 font-semibold">Duplicates</th>
                <th className="px-2 py-2 font-semibold">Invalid</th>
                <th className="px-2 py-2 font-semibold">Status</th>
                <th className="px-2 py-2 font-semibold">Action</th>
              </tr>
            </thead>
            <tbody>
              {batches.map((batch) => (
                <tr key={batch.id} className="border-b border-[var(--issm-line)]">
                  <td className="px-2 py-3 font-semibold">{batch.source_filename}</td>
                  <td className="px-2 py-3">
                    {batch.uploaded_by
                      ? staffNamesById[batch.uploaded_by] ?? shortId(batch.uploaded_by)
                      : "—"}
                  </td>
                  <td className="px-2 py-3">{formatDateTime(batch.uploaded_at)}</td>
                  <td className="px-2 py-3">
                    {batch.fixed_source ? ADMISSION_LEAD_SOURCE_LABELS[batch.fixed_source] : "Mixed"}
                  </td>
                  <td className="px-2 py-3">{batch.total_rows}</td>
                  <td className="px-2 py-3">
                    {batch.accepted_rows} / {batch.valid_rows}
                  </td>
                  <td className="px-2 py-3">{batch.duplicate_rows}</td>
                  <td className="px-2 py-3">{batch.invalid_rows}</td>
                  <td className="px-2 py-3">
                    <AdmissionsStatusBadge label={batch.status} tone={toneForBatchStatus(batch.status)} />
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
