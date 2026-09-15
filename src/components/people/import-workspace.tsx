"use client";

import { useActionState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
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
  const base = type === "STUDENT" ? "/academics/super-admin/students" : "/academics/super-admin/faculty";
  const [previewResult, previewAction, previewPending] = useActionState(
    async (_prev: ImportActionResult | null, formData: FormData) => {
      const result = await previewImportAction(formData);
      if (result.ok && result.jobId) {
        router.push(`${base}/import?jobId=${result.jobId}`);
      }
      return result;
    },
    null,
  );
  const [confirmResult, confirmAction, confirmPending] = useActionState(
    async (_prev: ImportActionResult | null, formData: FormData) => confirmImportAction(formData),
    null,
  );

  const invalidRows = rows.filter((row) => row.status === "INVALID");
  const validRows = rows.filter((row) => row.status === "VALID");

  return (
    <div className="space-y-6">
      <Button asChild variant="outline" size="sm">
        <Link href={base}>Back to {type === "STUDENT" ? "students" : "faculty"}</Link>
      </Button>

      {!configured ? (
        <Card>
          <CardHeader>
            <CardTitle>Database is not configured</CardTitle>
            <CardDescription>
              Import preview and confirm stay ready in code. No accounts will be
              created until a development Supabase project and service-role key
              are connected. Custom invitation email is deferred to Phase 8.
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
          <CardTitle>Upload {type === "STUDENT" ? "student" : "faculty"} file</CardTitle>
          <CardDescription>
            CSV or XLSX, 2 MB maximum. Invalid rows are never imported silently.
            Academic columns on student files are validated against masters and
            stored as pending mapping for Phase 5.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form action={previewAction} className="space-y-4">
            <input type="hidden" name="type" value={type} />
            <input
              type="file"
              name="file"
              accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              className="block w-full text-sm"
            />
            <Button type="submit" disabled={!configured || previewPending}>
              {previewPending ? "Validating..." : "Upload and preview"}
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
                <form action={confirmAction}>
                  <input type="hidden" name="jobId" value={currentJob.id} />
                  <input type="hidden" name="type" value={type} />
                  <Button type="submit" disabled={confirmPending || currentJob.valid_rows === 0 && currentJob.status === "PREVIEWED"}>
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
              <Button asChild variant="outline">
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
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-sm">
                <thead>
                  <tr className="border-b border-border text-muted-foreground">
                    <th className="py-2 pr-3 font-medium">File</th>
                    <th className="py-2 pr-3 font-medium">Status</th>
                    <th className="py-2 pr-3 font-medium">Rows</th>
                    <th className="py-2 font-medium">Open</th>
                  </tr>
                </thead>
                <tbody>
                  {jobs.map((job) => (
                    <tr key={job.id} className="border-b border-border/70">
                      <td className="py-3 pr-3">{job.source_filename}</td>
                      <td className="py-3 pr-3">{job.status}</td>
                      <td className="py-3 pr-3">
                        {job.imported_rows}/{job.total_rows}
                      </td>
                      <td className="py-3">
                        <Button asChild size="sm" variant="outline">
                          <Link href={`${base}/import?jobId=${job.id}`}>View</Link>
                        </Button>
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
    <div className="overflow-x-auto">
      <table className="w-full min-w-[640px] text-left text-sm">
        <thead>
          <tr className="border-b border-border text-muted-foreground">
            <th className="py-2 pr-3 font-medium">Row</th>
            <th className="py-2 pr-3 font-medium">Identity</th>
            <th className="py-2 pr-3 font-medium">Status</th>
            <th className="py-2 font-medium">Errors</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id} className="border-b border-border/70 align-top">
              <td className="py-3 pr-3">{row.row_number}</td>
              <td className="py-3 pr-3">
                {row.normalized_payload.identity?.registerNumber ??
                  row.normalized_payload.identity?.employeeId ??
                  "—"}{" "}
                · {row.normalized_payload.identity?.fullName ?? "—"}
              </td>
              <td className="py-3 pr-3">{row.status}</td>
              <td className="py-3 text-destructive">
                {(row.errors ?? []).join("; ") || "—"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
