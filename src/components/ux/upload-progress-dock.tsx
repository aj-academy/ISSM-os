"use client";

import { useSyncExternalStore } from "react";
import { IssmSpinner } from "@/components/ux/issm-loader";
import {
  cancelUploadTask,
  dismissUploadTask,
  formatByteCount,
  getServerUploadTasks,
  getUploadTasks,
  subscribeUploadTasks,
  uploadStatusLabel,
  type UploadTask,
} from "@/lib/uploads/upload-progress";

function useUploadTasks(): readonly UploadTask[] {
  return useSyncExternalStore(subscribeUploadTasks, getUploadTasks, getServerUploadTasks);
}

function ProgressBar({ task }: { task: UploadTask }) {
  const transferring = task.phase === "uploading" || task.phase === "preparing";
  const done = task.phase === "completed";
  const failed = task.phase === "failed" || task.phase === "cancelled";
  const percent = transferring && task.percent != null ? task.percent : done ? 100 : failed ? 100 : null;
  return (
    <div className="space-y-1.5">
      <div
        className="issm-adm-progress-track w-full"
        data-variant="dashboard"
        data-size="lg"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent ?? undefined}
        aria-label={uploadStatusLabel(task)}
        aria-valuetext={uploadStatusLabel(task)}
      >
        <div
          className="issm-adm-progress-fill"
          style={{
            width: `${percent ?? (transferring ? 28 : 100)}%`,
            ...(failed
              ? {
                  background:
                    "repeating-linear-gradient(90deg, #c62828 0, #c62828 9px, #fff 9px, #fff 11px)",
                }
              : done
                ? {
                    background:
                      "repeating-linear-gradient(90deg, #12805c 0, #12805c 9px, #fff 9px, #fff 11px)",
                  }
                : undefined),
          }}
        />
      </div>
      {percent != null ? (
        <p className="m-0 font-mono text-[11px] font-bold uppercase tracking-[0.12em] text-[var(--issm-ink)]">
          {failed ? "Failed" : done ? "Complete" : "Uploading"} {percent}%
        </p>
      ) : null}
    </div>
  );
}

function TaskCard({ task }: { task: UploadTask }) {
  const byteLabel =
    task.total != null && task.total > 0
      ? `${formatByteCount(task.loaded)} of ${formatByteCount(task.total)}`
      : task.loaded > 0
        ? `${formatByteCount(task.loaded)} transferred`
        : task.files[0]?.size
          ? formatByteCount(task.files.reduce((sum, file) => sum + file.size, 0))
          : "";
  return (
    <article className="rounded-lg border border-[var(--issm-line)] bg-white p-3 shadow-sm" aria-live="polite">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="m-0 truncate text-sm font-semibold text-[var(--issm-ink)]">
            {task.files.length === 1 ? task.files[0]?.name : `${task.files.length} files`}
          </p>
          {task.files.length > 1 ? (
            <ul className="m-0 mt-1 list-none p-0 text-xs text-[var(--issm-muted)]">
              {task.files.map((file) => (
                <li key={`${file.name}-${file.size}`} className="truncate">
                  {file.name}
                  {file.size ? ` · ${formatByteCount(file.size)}` : ""}
                  <span className="sr-only"> Included in the combined transfer.</span>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
        {task.phase === "uploading" || task.phase === "preparing" || task.phase === "validating" || task.phase === "processing" ? (
          <IssmSpinner className="mt-0.5 text-[var(--issm-brand)]" />
        ) : null}
      </div>
      <p className="m-0 mt-2 text-xs font-medium text-[var(--issm-ink)]">{uploadStatusLabel(task)}</p>
      {byteLabel ? <p className="m-0 mt-1 text-xs text-[var(--issm-muted)]">{byteLabel}</p> : null}
      <div className="mt-2">
        <ProgressBar task={task} />
      </div>
      {task.error ? (
        <p className="m-0 mt-2 text-xs text-[var(--issm-danger)]" role="alert">
          {task.error}
        </p>
      ) : null}
      <div className="mt-2 flex gap-2">
        {task.canCancel && (task.phase === "preparing" || task.phase === "uploading") ? (
          <button
            type="button"
            className="rounded-md border border-[var(--issm-line)] px-2 py-1 text-xs font-semibold"
            onClick={() => cancelUploadTask(task.id)}
          >
            Cancel
          </button>
        ) : null}
        {task.phase === "failed" || task.phase === "cancelled" ? (
          <button
            type="button"
            className="rounded-md border border-[var(--issm-line)] px-2 py-1 text-xs font-semibold"
            onClick={() => dismissUploadTask(task.id)}
          >
            Dismiss
          </button>
        ) : null}
      </div>
    </article>
  );
}

export function UploadProgressDock({ variant = "floating" }: { variant?: "floating" | "inline" }) {
  const tasks = useUploadTasks();
  if (tasks.length === 0) return null;
  const list = (
    <div className="grid gap-2" data-issm-upload-progress={variant}>
      {tasks.map((task) => (
        <TaskCard key={task.id} task={task} />
      ))}
    </div>
  );
  if (variant === "inline") return list;
  return (
    <div className="pointer-events-none fixed inset-x-3 bottom-3 z-[60] flex justify-end sm:inset-x-auto sm:right-4 sm:bottom-4 sm:w-[22rem]">
      <div className="pointer-events-auto w-full">{list}</div>
    </div>
  );
}
