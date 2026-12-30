"use client";

import { useAcademicToast } from "@/components/academic/academic-toast";
import { ImportRowsTable } from "@/components/people/import-rows-table";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { clearAllSoftDeskCaches } from "@/lib/academics/soft-desk-page-cache";
import type { FlaggedImportEmail, ImportProgress, ImportRowsPage } from "@/lib/imports/import-rows";
import {
  IMPORT_OUTCOME_LABELS,
  canRetryImport,
  deriveImportOutcome,
  importOutcomeMessage,
  isFinishedImport,
  type ImportOutcome,
} from "@/lib/imports/job-outcome";
import type { ImportJob } from "@/types/people";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

const OUTCOME_CLASSES: Partial<Record<ImportOutcome, string>> = {
  COMPLETED: "border-emerald-200 bg-emerald-50 text-emerald-950",
  COMPLETED_WITH_ERRORS: "border-amber-200 bg-amber-50 text-amber-950",
  FAILED: "border-red-200 bg-red-50 text-red-950",
};

const BUSY_WAIT_MS = 3_000;
const MAX_CONNECTION_RETRIES = 3;

type StepResult =
  | { ok: true; progress: ImportProgress & { busy?: boolean } }
  | { ok: false; message: string; retryable: boolean };

async function postStep(
  jobId: string,
  step: "confirm" | "retry" | "process",
  body: Record<string, unknown> = {},
): Promise<StepResult> {
  try {
    const res = await fetch(`/api/academics/admin/imports/${jobId}/${step}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
    });
    const json = (await res.json().catch(() => null)) as
      | { ok?: boolean; message?: string; progress?: ImportProgress & { busy?: boolean } }
      | null;
    if (res.ok && json?.ok && json.progress) return { ok: true, progress: json.progress };
    return {
      ok: false,
      message: json?.message ?? "The server did not respond as expected.",
      retryable: res.status >= 500,
    };
  } catch {
    return { ok: false, message: "The connection was interrupted.", retryable: true };
  }
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function ImportJobPanel({
  job,
  firstPage,
  flaggedEmails,
}: {
  job: ImportJob;
  firstPage: ImportRowsPage | null;
  flaggedEmails: FlaggedImportEmail[];
}) {
  const router = useRouter();
  const toast = useAcademicToast();
  const [progress, setProgress] = useState<ImportProgress | null>(null);
  const [running, setRunning] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [acknowledged, setAcknowledged] = useState(false);
  const [rowsVersion, setRowsVersion] = useState(0);
  const confirmInFlightRef = useRef(false);

  const live: ImportJob = progress
    ? {
        ...job,
        status: progress.status,
        imported_rows: progress.imported,
        skipped_rows: progress.skipped,
        failed_rows: progress.failed,
      }
    : job;
  const remaining = Math.max(
    0,
    live.total_rows - live.invalid_rows - live.imported_rows - live.skipped_rows - live.failed_rows,
  );
  const outcome = deriveImportOutcome(live);
  const finished = isFinishedImport(live);
  const noun = job.type === "STUDENT" ? "student" : "faculty member";
  const pendingFlagged = flaggedEmails.filter((row) => row.status !== "IMPORTED");
  const needsReview = pendingFlagged.length > 0 && (!finished || canRetryImport(live));
  const blockedByReview = needsReview && !acknowledged && live.status !== "IMPORTING";

  useEffect(() => {
    if (!running) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [running]);

  async function run(start: "confirm" | "retry") {
    if (confirmInFlightRef.current) return;
    confirmInFlightRef.current = true;
    setRunning(true);
    setProblem(null);
    try {
      let result = await postStep(job.id, start, { acknowledgeEmailWarnings: acknowledged });
      let failures = 0;
      for (;;) {
        if (!result.ok) {
          // Accepting an import is never repeated automatically; processing is safe to resume.
          const canResume = result.retryable && failures > 0 && failures <= MAX_CONNECTION_RETRIES;
          if (!canResume) {
            const message = failures > 0 ? `Import paused. ${result.message} Continue to resume it.` : result.message;
            setProblem(message);
            toast.error(message);
            return;
          }
          await wait(1_000 * 2 ** failures);
        } else {
          failures = 0;
          setProgress(result.progress);
          setRowsVersion((n) => n + 1);
          if (result.progress.status !== "IMPORTING") {
            announce(result.progress);
            return;
          }
          if (result.progress.busy) await wait(BUSY_WAIT_MS);
        }
        const next = await postStep(job.id, "process");
        if (!next.ok) failures += 1;
        result = next;
      }
    } finally {
      confirmInFlightRef.current = false;
      setRunning(false);
      // Imported students must appear in the directory without a reload or a new login.
      clearAllSoftDeskCaches();
      router.refresh();
    }
  }

  function announce(done: ImportProgress) {
    const summary = {
      status: done.status,
      imported_rows: done.imported,
      skipped_rows: done.skipped,
      failed_rows: done.failed,
    };
    const result = deriveImportOutcome(summary);
    const tone = result === "COMPLETED" ? "success" : result === "COMPLETED_WITH_ERRORS" ? "warning" : "error";
    toast.push({ tone, message: importOutcomeMessage(summary), durationMs: 8_000 });
  }

  const processed = live.imported_rows + live.skipped_rows + live.failed_rows;
  const toProcess = processed + remaining;
  const errorRows = live.invalid_rows + live.skipped_rows + live.failed_rows;

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          {finished ? "Import result" : "Preview"}: {job.source_filename}
        </CardTitle>
        <CardDescription>Status: {IMPORT_OUTCOME_LABELS[outcome]}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
          <Stat label="Total rows" value={live.total_rows} />
          <Stat label="Ready to import" value={remaining} />
          <Stat label="Imported" value={live.imported_rows} />
          <Stat label="Conflicts" value={live.skipped_rows} />
          <Stat label="Failed" value={live.failed_rows} />
          <Stat label="Invalid" value={live.invalid_rows} />
        </dl>

        {finished ? (
          <p
            className={`rounded-md border px-3 py-2 text-sm font-medium ${OUTCOME_CLASSES[outcome] ?? "border-[var(--issm-line)]"}`}
            role={outcome === "FAILED" ? "alert" : "status"}
          >
            {importOutcomeMessage(live)}
          </p>
        ) : null}

        {live.status === "IMPORTING" ? (
          <div className="space-y-1">
            <div
              className="h-2 overflow-hidden rounded bg-[#e8ebf2]"
              role="progressbar"
              aria-label="Rows processed"
              aria-valuemin={0}
              aria-valuemax={toProcess}
              aria-valuenow={processed}
            >
              <div
                className="h-full bg-[var(--issm-navy)] transition-[width]"
                style={{ width: `${toProcess === 0 ? 0 : (processed / toProcess) * 100}%` }}
              />
            </div>
            <p className="text-sm" role="status">
              {processed} of {toProcess} rows processed.{" "}
              {running
                ? "Keep this tab open. If it closes, the import pauses and you can continue it later."
                : "This import is paused. Continue to finish the remaining rows."}
            </p>
          </div>
        ) : null}

        {needsReview ? (
          <div className="space-y-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-950">
            <p className="font-medium">
              {pendingFlagged.length} email{pendingFlagged.length === 1 ? "" : "s"} may be mistyped
            </p>
            <ul className="max-h-40 list-disc space-y-1 overflow-auto pl-5">
              {pendingFlagged.map((row) => (
                <li key={row.rowNumber}>
                  Excel row {row.rowNumber}: {row.email}. {row.message}
                </li>
              ))}
            </ul>
            <p>
              Emails are never changed for you, and cannot be changed after the {noun} is imported. If an
              address is wrong, correct it in the file and upload the file again.
            </p>
            {live.status !== "IMPORTING" ? (
              <label className="flex items-start gap-2 font-medium">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={acknowledged}
                  disabled={running}
                  onChange={(event) => setAcknowledged(event.target.checked)}
                />
                I checked these addresses. Import them exactly as written.
              </label>
            ) : null}
          </div>
        ) : null}

        <div className="flex flex-wrap gap-2">
          {remaining > 0 && outcome !== "COMPLETED" ? (
            <form data-issm-confirm="save" action={() => void run("confirm")}>
              <Button
                type="submit"
                size="compact"
                disabled={blockedByReview}
                loading={running}
                loadingLabel="Importing"
              >
                {live.status === "IMPORTING" ? "Continue import" : `Confirm import (${remaining})`}
              </Button>
            </form>
          ) : null}
          {canRetryImport(live) ? (
            <form data-issm-confirm="save" action={() => void run("retry")}>
              <Button
                type="submit"
                size="compact"
                disabled={blockedByReview}
                loading={running}
                loadingLabel="Retrying"
              >
                Retry skipped and failed rows ({live.skipped_rows + live.failed_rows})
              </Button>
            </form>
          ) : null}
          {errorRows > 0 ? (
            <>
              <Button asChild size="compact" variant="outline">
                <a href={`/api/imports/${job.id}/errors?format=xlsx`}>Error report (Excel)</a>
              </Button>
              <Button asChild size="compact" variant="outline">
                <a href={`/api/imports/${job.id}/errors?format=csv`}>Error report (CSV)</a>
              </Button>
            </>
          ) : null}
        </div>
        {canRetryImport(live) ? (
          <p className="text-[12px] text-[var(--issm-muted)]">
            Retrying never repeats an imported row. Rows that still conflict stay blocked, with the reason
            shown below.
          </p>
        ) : null}
        {problem ? (
          <p className="text-sm text-destructive" role="alert">
            {problem}
          </p>
        ) : null}

        <ImportRowsTable
          jobId={job.id}
          firstPage={firstPage}
          version={rowsVersion}
          counts={{
            ALL: live.total_rows,
            VALID: remaining,
            INVALID: live.invalid_rows,
            CONFLICT: live.skipped_rows,
            IMPORTED: live.imported_rows,
            FAILED: live.failed_rows,
          }}
        />
      </CardContent>
    </Card>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-md border border-[var(--issm-line)] px-3 py-2">
      <dt className="text-[12px] text-[var(--issm-muted)]">{label}</dt>
      <dd className="m-0 text-lg font-semibold tabular-nums text-[var(--issm-ink)]">{value}</dd>
    </div>
  );
}
