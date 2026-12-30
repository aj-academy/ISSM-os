"use client";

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
import { ImportJobPanel } from "@/components/people/import-job-panel";
import { IssmDataTable } from "@/components/datatable/issm-data-table";
import type { IssmDataTableColumn } from "@/lib/datatable/initialize-datatable";
import {
  SoftDeskPageCache,
  buildSoftDeskPageKey,
  clearAllSoftDeskCaches,
  softReplaceUrl,
} from "@/lib/academics/soft-desk-page-cache";
import { IMPORT_OUTCOME_LABELS, deriveImportOutcome } from "@/lib/imports/job-outcome";
import type { FlaggedImportEmail, ImportRowsPage } from "@/lib/imports/import-rows";
import type { ImportJob, ImportJobType } from "@/types/people";
import { Upload } from "lucide-react";
import { useActionState, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";

type ImportActionResult =
  | { ok: true; message: string; jobId?: string }
  | { ok: false; message: string };

export function ImportWorkspace({
  type,
  configured,
  loadError,
  jobs,
  jobsTotal = jobs.length,
  jobsPage = 1,
  jobsPageSize = 20,
  currentJob,
  firstPage = null,
  flaggedEmails = [],
  deskAuthKey = "session",
}: {
  type: ImportJobType;
  configured: boolean;
  loadError?: string;
  jobs: ImportJob[];
  jobsTotal?: number;
  jobsPage?: number;
  jobsPageSize?: number;
  currentJob?: ImportJob | null;
  firstPage?: ImportRowsPage | null;
  flaggedEmails?: FlaggedImportEmail[];
  deskAuthKey?: string;
}) {
  const router = useRouter();
  const toast = useAcademicToast();
  const base = type === "STUDENT" ? "/academics/admin/students" : "/academics/admin/faculty";
  const [liveJobs, setLiveJobs] = useState(jobs);
  const [liveJobsTotal, setLiveJobsTotal] = useState(jobsTotal);
  const [liveJobsPage, setLiveJobsPage] = useState(jobsPage);
  const [liveJobsPageSize, setLiveJobsPageSize] = useState(jobsPageSize);
  const [historyPending, setHistoryPending] = useState(false);
  const historyPageCacheRef = useRef(
    new SoftDeskPageCache<ImportJob>({ ttlMs: 120_000, maxEntries: 32 }),
  );
  const hydratedSnapRef = useRef<unknown>(null);
  useEffect(() => {
    const cache = historyPageCacheRef.current;
    return () => {
      cache.dispose();
    };
  }, []);
  const historyAbortRef = useRef<AbortController | null>(null);
  const historyGenRef = useRef(0);
  const [historySnap, setHistorySnap] = useState({ jobs, jobsTotal, jobsPage, jobsPageSize });
  if (
    jobs !== historySnap.jobs ||
    jobsTotal !== historySnap.jobsTotal ||
    jobsPage !== historySnap.jobsPage ||
    jobsPageSize !== historySnap.jobsPageSize
  ) {
    setHistorySnap({ jobs, jobsTotal, jobsPage, jobsPageSize });
    setLiveJobs(jobs);
    setLiveJobsTotal(jobsTotal);
    setLiveJobsPage(jobsPage);
    setLiveJobsPageSize(jobsPageSize);
  }
  useEffect(() => {
    const cache = historyPageCacheRef.current;
    cache.bindAuthKey(deskAuthKey);
    if (hydratedSnapRef.current !== null && hydratedSnapRef.current !== historySnap) {
      cache.clear();
    }
    hydratedSnapRef.current = historySnap;
    const key = buildSoftDeskPageKey(
      { authKey: deskAuthKey, resource: `academics-import-history-${type.toLowerCase()}` },
      { page: historySnap.jobsPage, pageSize: historySnap.jobsPageSize },
    );
    cache.set(key, {
      rows: historySnap.jobs,
      total: historySnap.jobsTotal,
      totalExact: true,
    });
  }, [deskAuthKey, historySnap, type]);

  const [previewResult, previewAction, previewPending] = useActionState(
    async (_prev: ImportActionResult | null, formData: FormData) => {
      let result: ImportActionResult;
      try {
        const res = await fetch("/api/academics/admin/imports/preview", {
          method: "POST",
          body: formData,
          credentials: "same-origin",
        });
        const body = (await res.json().catch(() => null)) as ImportActionResult | null;
        if (body && typeof body.ok === "boolean") {
          result = body;
        } else {
          result = {
            ok: false,
            message: res.ok
              ? "Unexpected response from import preview."
              : "Unable to validate import file. Please retry.",
          };
        }
      } catch {
        result = { ok: false, message: "Upload failed due to a network error. Please retry." };
      }
      if (result.ok && result.jobId) {
        clearAllSoftDeskCaches();
        toast.success("Import file validated. Review the preview.");
        router.push(`${base}/import?jobId=${result.jobId}`);
      } else if (!result.ok) {
        toast.error(academicFeedbackMessage(result.message, "Unable to validate import file."));
      }
      return result;
    },
    null,
  );
  const [, startContinue] = useTransition();

  async function loadHistoryPage(nextPage: number, nextPageSize: number) {
    const params = new URLSearchParams();
    if (currentJob?.id) params.set("jobId", currentJob.id);
    if (nextPage > 1) params.set("historyPage", String(nextPage));
    const href = `${base}/import${params.toString() ? `?${params}` : ""}`;
    softReplaceUrl(href);

    const auth = { authKey: deskAuthKey, resource: `academics-import-history-${type.toLowerCase()}` };
    const key = buildSoftDeskPageKey(auth, { page: nextPage, pageSize: nextPageSize });
    const cached = historyPageCacheRef.current.get(key);
    if (cached) {
      setLiveJobs(cached.rows);
      setLiveJobsTotal(cached.total);
      setLiveJobsPage(nextPage);
      setLiveJobsPageSize(nextPageSize);
      return;
    }

    historyAbortRef.current?.abort();
    const abort = new AbortController();
    historyAbortRef.current = abort;
    const gen = ++historyGenRef.current;
    setHistoryPending(true);
    try {
      const entry = await historyPageCacheRef.current.load(key, async () => {
        const res = await fetch("/api/academics/admin/imports/history/page", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ type, page: nextPage, pageSize: nextPageSize }),
          signal: abort.signal,
          cache: "no-store",
        });
        const json = (await res.json()) as {
          ok?: boolean;
          message?: string;
          rows?: ImportJob[];
          total?: number;
        };
        if (!res.ok || json.ok === false) {
          throw new Error(json.message || "Import history could not be loaded.");
        }
        return {
          rows: json.rows ?? [],
          total: Number(json.total ?? 0),
          totalExact: true,
        };
      });
      if (gen !== historyGenRef.current || abort.signal.aborted || !entry) return;
      setLiveJobs(entry.rows);
      setLiveJobsTotal(entry.total);
      setLiveJobsPage(nextPage);
      setLiveJobsPageSize(nextPageSize);
      if (nextPage * nextPageSize < entry.total) {
        const nextKey = buildSoftDeskPageKey(auth, { page: nextPage + 1, pageSize: nextPageSize });
        void historyPageCacheRef.current.load(nextKey, async () => {
          const res = await fetch("/api/academics/admin/imports/history/page", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ type, page: nextPage + 1, pageSize: nextPageSize }),
            cache: "no-store",
          });
          const json = (await res.json()) as { ok?: boolean; rows?: ImportJob[]; total?: number };
          if (!res.ok || json.ok === false) return null;
          return { rows: json.rows ?? [], total: Number(json.total ?? 0), totalExact: true };
        });
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      if (gen !== historyGenRef.current) return;
      startContinue(() => router.push(href));
    } finally {
      if (gen === historyGenRef.current) setHistoryPending(false);
    }
  }

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedFileName, setSelectedFileName] = useState<string | null>(null);

  const historyColumns = useMemo<IssmDataTableColumn<ImportJob>[]>(
    () => [
      { key: "file", label: "File", getValue: (job) => job.source_filename },
      { key: "status", label: "Status", getValue: (job) => IMPORT_OUTCOME_LABELS[deriveImportOutcome(job)] },
      {
        key: "rows",
        label: "Rows",
        getValue: (job) => `${job.imported_rows}/${job.total_rows}`,
      },
      { key: "actions", label: "Actions", sortable: false, getValue: () => "" },
    ],
    [],
  );

  return (
    <div className="space-y-6">
      {!configured ? (
        <Card>
          <CardHeader>
            <CardTitle>This page is unavailable</CardTitle>
            <CardDescription>
              This page cannot be loaded right now. Try again later or contact your administrator.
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
          <CardTitle>Bulk import: {type === "STUDENT" ? "Students" : "Faculty"}</CardTitle>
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
            <div className="rounded-md border border-dashed border-[var(--issm-line)] bg-[#f7f8fb] px-4 py-5 text-center">
              <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-white text-[var(--issm-navy)] shadow-sm">
                <Upload className="h-5 w-5" aria-hidden />
              </div>
              <p className="m-0 mt-3 text-[14px] font-semibold text-[var(--issm-ink)]">
                Choose a CSV or XLSX file
              </p>
              <p className="m-0 mt-1 text-[12px] text-[var(--issm-muted)]">
                Supported formats: .csv, .xlsx · Maximum 2 MB
              </p>
              <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
                <Button
                  type="button"
                  size="compact"
                  disabled={!configured || previewPending}
                  onClick={() => fileInputRef.current?.click()}
                >
                  <Upload className="mr-1.5 h-3.5 w-3.5" aria-hidden />
                  Choose File
                </Button>
                <input
                  ref={fileInputRef}
                  type="file"
                  name="file"
                  accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                  className="sr-only"
                  disabled={!configured || previewPending}
                  onChange={(event) => {
                    const file = event.target.files?.[0] ?? null;
                    setSelectedFileName(file?.name ?? null);
                  }}
                />
                <span className="text-[12px] text-[var(--issm-muted)]">
                  {selectedFileName ? (
                    <>
                      Selected: <strong className="text-[var(--issm-ink)]">{selectedFileName}</strong>
                    </>
                  ) : (
                    "No file selected"
                  )}
                </span>
              </div>
            </div>
            <Button
              type="submit"
              size="compact"
              disabled={!configured || previewPending || !selectedFileName}
              loading={previewPending}
              loadingLabel="Validating…"
            >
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
        <ImportJobPanel
          key={currentJob.id}
          job={currentJob}
          firstPage={firstPage}
          flaggedEmails={flaggedEmails}
        />
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Import history</CardTitle>
          <CardDescription>Recent jobs for this institution only.</CardDescription>
        </CardHeader>
        <CardContent>
          <IssmDataTable
            tableId="import-job-history"
            className="lead-desk-datatable"
            mode="server"
            columnSort={false}
            preserveDataOnLoading
            loading={historyPending}
            rows={liveJobs}
            columns={historyColumns}
            getRowKey={(job) => job.id}
            serverTotal={liveJobsTotal}
            serverPage={liveJobsPage}
            serverPageSize={liveJobsPageSize}
            serverSearch=""
            onServerQueryChange={(next) => {
              void loadHistoryPage(next.page, next.pageSize);
            }}
            emptyMessage="No import jobs yet."
            tableClassName="min-w-[640px]"
            renderRow={(job) => (
              <>
                <td className="px-3 py-2">{job.source_filename}</td>
                <td className="px-3 py-2">{IMPORT_OUTCOME_LABELS[deriveImportOutcome(job)]}</td>
                <td className="px-3 py-2">
                  {job.imported_rows}/{job.total_rows}
                </td>
                <td className="academic-col-actions px-3 py-2">
                  <AcademicIconLink
                    label={`View import ${job.source_filename}`}
                    icon="view"
                    href={`${base}/import?jobId=${job.id}`}
                  />
                </td>
              </>
            )}
          />
        </CardContent>
      </Card>
    </div>
  );
}
