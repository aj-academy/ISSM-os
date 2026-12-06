"use client";

import { AcademicBackLink } from "@/components/academic/academic-back-link";
import { AcademicIconLink } from "@/components/academic/academic-icon-action";
import {
  academicFeedbackMessage,
  useAcademicToast,
} from "@/components/academic/academic-toast";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  confirmImportAction,
  previewImportAction,
  type ImportActionResult,
} from "@/server/actions/imports";
import type { ImportJob, ImportJobRow, ImportJobType } from "@/types/people";
import { useActionState } from "react";
import { useRouter } from "next/navigation";

export function ImportWorkspace({
  type,
  configured,
  loadError,
  jobs,
  currentJob,
  rows,
}: {
  type: ImportJobType;
  configured: boolean;
  loadError?: string;
  jobs: ImportJob[];
  currentJob?: ImportJob | null;
  rows: ImportJobRow[];
}) {
  const router = useRouter();
  const toast = useAcademicToast();
  const base = type === "STUDENT" ? "/academics/admin/students" : "/academics/admin/faculty";
  const [previewResult, previewAction, previewPending] = useActionState(
    async (_prev: ImportActionResult | null, formData: FormData) => {
      const result = await previewImportAction(formData);
      if (result.ok && result.jobId) {
        toast.success("Import file validated. Review the preview.");
        router.push(`${base}/import?jobId=${result.jobId}`);
      } else if (!result.ok) {
        toast.error(academicFeedbackMessage(result.message, "Unable to validate import file."));
      }
      return result;
    },
    null,
  );
  const [confirmResult, confirmAction, confirmPending] = useActionState(
    async (_prev: ImportActionResult | null, formData: FormData) => {
      const result = await confirmImportAction(formData);
      if (result.ok) {
        if (typeof result.remaining === "number" && result.remaining > 0) {
          toast.success(result.message || `Imported a batch. ${result.remaining} rows remaining.`);
        } else {
          toast.success(
            type === "STUDENT" ? "Student import completed." : "Faculty import completed.",
          );
        }
      } else {
        toast.error(academicFeedbackMessage(result.message, "Import could not be completed."));
      }
      return result;
    },
    null,
  );

  const invalidRows = rows.filter((row) => row.status === "INVALID");
  const validRows = rows.filter((row) => row.status === "VALID");

  return (
    <div className="space-y-6">
      <AcademicBackLink href={base} />

      {!configured ? (
        <Card>
          <CardHeader>
            <CardTitle>Database is not configured</CardTitle>
            <CardDescription>
              Connect a development Supabase project before importing.
            </CardDescription>
          </CardHeader>
        </Card>
      ) : null}

      {loadError ? (
        <Card>
          <CardHeader>
            <CardTitle>Unable to load import</CardTitle>
            <CardDescription>{loadError}</CardDescription>
          </CardHeader>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Bulk Import — {type === "STUDENT" ? "Students" : "Faculty"}</CardTitle>
          <CardDescription>
            Upload → Validate → Preview → Confirm. CSV or XLSX, 2 MB maximum. Invalid rows are never
            imported silently.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {type === "STUDENT" ? (
            <div className="flex flex-wrap gap-2">
              <Button asChild size="compact" variant="outline">
                <a
                  href="/academics/admin/students/import/template?format=xlsx"
                  download="ISSM_Student_Bulk_Import_Template.xlsx"
                >
                  Download Excel Template
                </a>
              </Button>
              <Button asChild size="compact" variant="outline">
                <a
                  href="/academics/admin/students/import/template?format=csv"
                  download="ISSM_Student_Bulk_Import_Template.csv"
                >
                  Download CSV Template
                </a>
              </Button>
            </div>
          ) : null}
          <ol className="list-decimal space-y-1 pl-5 text-[12px] text-[var(--issm-muted)]">
            <li>Download the template and fill required identity fields</li>
            <li>Upload the completed CSV / XLSX file</li>
            <li>Review valid, invalid, and conflict rows</li>
            <li>Confirm import — only valid rows are created</li>
          </ol>
          <form data-issm-confirm="save" action={previewAction} className="space-y-4">
            <input type="hidden" name="type" value={type} />
            <input
              type="file"
              name="file"
              accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              className="block w-full text-sm"
            />
            <Button type="submit" size="compact" disabled={!configured || previewPending} loading={previewPending} loadingLabel="Validating...">
              Upload and preview
            </Button>
            {previewResult ? (
              <p className={`text-sm ${previewResult.ok ? "text-foreground" : "text-destructive"}`}>
                {previewResult.message}
              </p>
            ) : null}
          </form>
        </CardContent>
      </Card>

      {currentJob ? (
        <Card>
          <CardHeader>
            <CardTitle>Preview: {currentJob.source_filename}</CardTitle>
            <CardDescription>
              {currentJob.valid_rows} valid · {currentJob.invalid_rows} invalid ·{" "}
              {currentJob.imported_rows} imported · {currentJob.skipped_rows} skipped ·{" "}
              {currentJob.failed_rows} failed · status {currentJob.status}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {invalidRows.length > 0 ? (
              <div className="space-y-2">
                <p className="text-sm font-medium">Invalid rows (shown before confirm)</p>
                <RowTable rows={invalidRows} />
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">No invalid rows in this preview.</p>
            )}
            {validRows.length > 0 ? (
              <div className="space-y-2">
                <p className="text-sm font-medium">Valid rows ready to import</p>
                <RowTable rows={validRows.slice(0, 20)} />
              </div>
            ) : null}

            <div className="flex flex-wrap gap-2">
              {currentJob.status !== "COMPLETED" ? (
                <form data-issm-confirm="save" action={confirmAction}>
                  <input type="hidden" name="jobId" value={currentJob.id} />
                  <input type="hidden" name="type" value={type} />
                  <Button type="submit" size="compact" disabled={confirmPending || currentJob.valid_rows === 0 && currentJob.status === "PREVIEWED"}>
                    {confirmPending
                      ? "Importing..."
                      : currentJob.status === "IMPORTING"
                        ? "Continue import"
                        : "Confirm import"}
                  </Button>
                </form>
              ) : (
                <p className="text-sm text-muted-foreground">
                  This job is complete. Confirming again will not create duplicates.
                </p>
              )}
              <Button asChild size="compact" variant="outline">
                <a href={`/api/imports/${currentJob.id}/errors`}>Download error report</a>
              </Button>
            </div>
            {confirmResult ? (
              <p className={`text-sm ${confirmResult.ok ? "text-foreground" : "text-destructive"}`}>
                {confirmResult.message}
              </p>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Import history</CardTitle>
          <CardDescription>Recent jobs for this institution only.</CardDescription>
        </CardHeader>
        <CardContent>
          {jobs.length === 0 ? (
            <p className="text-sm text-muted-foreground">No import jobs yet.</p>
          ) : (
            <div className="academic-table-wrap scrollbar-hidden">
              <table className="academic-table min-w-[640px]">
                <thead>
                  <tr>
                    <th>File</th>
                    <th>Status</th>
                    <th>Rows</th>
                    <th className="academic-col-actions">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {jobs.map((job) => (
                    <tr key={job.id}>
                      <td>{job.source_filename}</td>
                      <td>{job.status}</td>
                      <td>
                        {job.imported_rows}/{job.total_rows}
                      </td>
                      <td className="academic-col-actions">
                        <AcademicIconLink
                          label={`View import ${job.source_filename}`}
                          icon="view"
                          href={`${base}/import?jobId=${job.id}`}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function RowTable({ rows }: { rows: ImportJobRow[] }) {
  return (
    <div className="academic-table-wrap scrollbar-hidden">
      <table className="academic-table min-w-[640px]">
        <thead>
          <tr>
            <th>Row</th>
            <th>Identity</th>
            <th>Status</th>
            <th>Errors</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id}>
              <td>{row.row_number}</td>
              <td>
                {row.normalized_payload.identity?.registerNumber ??
                  row.normalized_payload.identity?.employeeId ??
                  "—"}{" "}
                · {row.normalized_payload.identity?.fullName ?? "—"}
              </td>
              <td>{row.status}</td>
              <td className="text-destructive">
                {(row.errors ?? []).join("; ") || "—"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
