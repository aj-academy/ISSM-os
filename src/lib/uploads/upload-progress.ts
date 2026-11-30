/**
 * Real upload progress. Percentages come only from transferred bytes.
 * A transferred body stays in validation or processing until the server
 * response says the operation finished. Nothing here invents a percentage.
 */

export type UploadPhase =
  | "preparing"
  | "uploading"
  | "transferred"
  | "validating"
  | "processing"
  | "completed"
  | "failed"
  | "cancelled";

export type UploadFileInfo = {
  name: string;
  size: number;
};

export type UploadTask = {
  id: string;
  files: UploadFileInfo[];
  loaded: number;
  total: number | null;
  percent: number | null;
  phase: UploadPhase;
  error: string | null;
  processedRecords: number | null;
  totalRecords: number | null;
  canCancel: boolean;
};

export type UploadProgressSnapshot = {
  phase: UploadPhase;
  loaded: number;
  total: number | null;
  percent: number | null;
};

const listeners = new Set<() => void>();
let tasks: UploadTask[] = [];
let snapshot: readonly UploadTask[] = tasks;
let sequence = 0;
const aborters = new Map<string, () => void>();

function emit() {
  snapshot = tasks;
  for (const listener of listeners) listener();
}

export function subscribeUploadTasks(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getUploadTasks(): readonly UploadTask[] {
  return snapshot;
}

export function getServerUploadTasks(): readonly UploadTask[] {
  return EMPTY_TASKS;
}

const EMPTY_TASKS: readonly UploadTask[] = [];

export function uploadPercent(loaded: number, total: number | null): number | null {
  if (total == null || !Number.isFinite(total) || total <= 0 || !Number.isFinite(loaded)) return null;
  return Math.max(0, Math.min(100, Math.floor((loaded / total) * 100)));
}

export function isSpreadsheetName(name: string): boolean {
  return /\.(csv|xlsx|xls)$/i.test(name);
}

/** Phase after a real progress event. Completion is never inferred from 100%. */
export function uploadPhaseForProgress(input: {
  loaded: number;
  total: number | null;
  readyState: number;
  fileNames: string[];
  terminal?: UploadPhase | null;
}): UploadPhase {
  if (input.terminal === "cancelled" || input.terminal === "failed" || input.terminal === "completed") {
    return input.terminal;
  }
  const percent = uploadPercent(input.loaded, input.total);
  if (percent != null && percent >= 100) {
    if (input.readyState >= 3 && input.readyState < 4) return "processing";
    return input.fileNames.some(isSpreadsheetName) ? "processing" : "validating";
  }
  if (input.loaded > 0) return "uploading";
  return "preparing";
}

export function uploadStatusLabel(task: Pick<UploadTask, "phase" | "files" | "percent" | "processedRecords" | "totalRecords">): string {
  const name = task.files.length === 1 ? task.files[0]?.name ?? "file" : `${task.files.length} files`;
  switch (task.phase) {
    case "preparing":
      return `Preparing ${name}`;
    case "uploading":
      return task.percent == null ? `Uploading ${name}` : `Uploading ${name} — ${task.percent}%`;
    case "transferred":
      return `Transferred ${name}. Waiting for the server.`;
    case "validating":
      return `Transferred ${name}. Waiting for the server to confirm.`;
    case "processing":
      if (task.processedRecords != null && task.totalRecords != null) {
        return `Processing ${name} — ${task.processedRecords} of ${task.totalRecords} records`;
      }
      if (task.processedRecords != null) {
        return `Processing ${name} — ${task.processedRecords} records`;
      }
      return `Transferred ${name}. The server is validating and processing it.`;
    case "completed":
      return `Upload complete — ${name}`;
    case "failed":
      return `Upload failed — ${name}`;
    case "cancelled":
      return `Upload cancelled — ${name}`;
    default:
      return name;
  }
}

export function formatByteCount(bytes: number | null | undefined): string {
  if (bytes == null || !Number.isFinite(bytes) || bytes < 0) return "";
  if (bytes < 1024) return `${Math.floor(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formDataHasUpload(body: unknown): body is FormData {
  if (typeof FormData === "undefined" || !(body instanceof FormData)) return false;
  for (const value of body.values()) {
    if (typeof File !== "undefined" && value instanceof File && value.size > 0 && value.name.trim() !== "") {
      return true;
    }
  }
  return false;
}

export function filesFromFormData(body: FormData): UploadFileInfo[] {
  const files: UploadFileInfo[] = [];
  for (const value of body.values()) {
    if (typeof File !== "undefined" && value instanceof File && value.size > 0 && value.name.trim()) {
      files.push({ name: value.name, size: value.size });
    }
  }
  return files;
}

export function beginUploadTask(files: UploadFileInfo[], abort: (() => void) | null): string {
  const id = `upload-${Date.now().toString(36)}-${(sequence += 1)}`;
  if (abort) aborters.set(id, abort);
  const task: UploadTask = {
    id,
    files,
    loaded: 0,
    total: files.reduce((sum, file) => sum + file.size, 0) || null,
    percent: null,
    phase: "preparing",
    error: null,
    processedRecords: null,
    totalRecords: null,
    canCancel: Boolean(abort),
  };
  tasks = [task, ...tasks].slice(0, 6);
  emit();
  return id;
}

const TERMINAL_PHASES = new Set<UploadPhase>(["completed", "failed", "cancelled"]);

export function updateUploadTask(
  id: string,
  patch: Partial<Pick<UploadTask, "loaded" | "total" | "percent" | "phase" | "error" | "processedRecords" | "totalRecords" | "canCancel">>,
) {
  tasks = tasks.map((task) => {
    if (task.id !== id) return task;
    if (TERMINAL_PHASES.has(task.phase) && patch.phase && !TERMINAL_PHASES.has(patch.phase)) return task;
    return { ...task, ...patch };
  });
  emit();
}

export function noteUploadProcessing(
  id: string,
  input: { processedRecords?: number | null; totalRecords?: number | null },
) {
  updateUploadTask(id, {
    phase: "processing",
    processedRecords: input.processedRecords ?? null,
    totalRecords: input.totalRecords ?? null,
  });
}

export function cancelUploadTask(id: string) {
  const abort = aborters.get(id);
  const task = tasks.find((item) => item.id === id);
  if (!task || (task.phase !== "preparing" && task.phase !== "uploading")) return;
  abort?.();
  aborters.delete(id);
  updateUploadTask(id, {
    phase: "cancelled",
    canCancel: false,
    error: "Upload cancelled. It was not retried.",
  });
}

export function dismissUploadTask(id: string) {
  aborters.delete(id);
  tasks = tasks.filter((task) => task.id !== id);
  emit();
}

export function finishUploadTask(id: string, phase: "completed" | "failed" | "cancelled", error?: string | null) {
  aborters.delete(id);
  updateUploadTask(id, {
    phase,
    canCancel: false,
    error: error ?? null,
    percent: phase === "completed" ? 100 : tasks.find((task) => task.id === id)?.percent ?? null,
  });
  if (phase === "completed") {
    const removeId = id;
    setTimeout(() => dismissUploadTask(removeId), 6000);
  }
}

/** Test helper. Not used by the application. */
export function resetUploadTasksForTests() {
  tasks = [];
  snapshot = tasks;
  aborters.clear();
  sequence = 0;
  emit();
}
