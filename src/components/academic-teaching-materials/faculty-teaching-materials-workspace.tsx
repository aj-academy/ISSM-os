"use client";

import { useMemo, useRef, useState, useSyncExternalStore, useTransition } from "react";
import { useRouter } from "next/navigation";
import { FolderOpen, X } from "lucide-react";
import {
  AcademicIconAction,
  AcademicIconActions,
} from "@/components/academic/academic-icon-action";
import { AcademicConfirmDialog } from "@/components/academic/academic-confirm-dialog";
import { AcademicsLargeModal } from "@/components/academic/academic-dialog";
import { AcademicsDeskKpiChips } from "@/components/academics/desk/academics-desk-kpi-chips";
import { IssmDataTable } from "@/components/datatable/issm-data-table";
import { Button } from "@/components/ui/button";
import { teachingMaterialsListHref } from "@/lib/academic/teaching-materials-list-query";
import { formatDisplayDate } from "@/lib/datetime/display-format";
import type { IssmDataTableColumn } from "@/lib/datatable/initialize-datatable";
import {
  getServerUploadTasks,
  getUploadTasks,
  subscribeUploadTasks,
} from "@/lib/uploads/upload-progress";
import { uploadWithProgress } from "@/lib/uploads/xhr-form-upload";
import {
  archiveAcademicTeachingMaterialAction,
  getAcademicTeachingMaterialDownloadUrlAction,
  publishAcademicTeachingMaterialAction,
  unpublishAcademicTeachingMaterialAction,
  updateAcademicTeachingMaterialDraftAction,
} from "@/server/actions/academic-teaching-materials";
import type { FacultyTeachingMaterialsPageData } from "@/server/services/academic-teaching-materials/workspace";
import {
  ACADEMIC_TEACHING_MATERIAL_STATUS_LABELS,
  ACADEMIC_TEACHING_MATERIALS_MAX_FILE_SIZE_MB,
  type AcademicTeachingMaterialListRow,
} from "@/types/academic-teaching-materials";

function formatFileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

type MaterialRow = AcademicTeachingMaterialListRow & { sno: number };

function fileTypeLabel(mimeType: string, fileName: string) {
  const ext = fileName.includes(".")
    ? fileName.slice(fileName.lastIndexOf(".") + 1).toUpperCase()
    : "";
  if (ext) return ext;
  if (mimeType.includes("pdf")) return "PDF";
  if (mimeType.includes("word")) return "DOC";
  if (mimeType.includes("presentation") || mimeType.includes("powerpoint")) return "PPT";
  if (mimeType.includes("jpeg")) return "JPEG";
  if (mimeType.includes("png")) return "PNG";
  if (mimeType.includes("text")) return "TXT";
  return mimeType || "FILE";
}

export function FacultyTeachingMaterialsWorkspace(data: FacultyTeachingMaterialsPageData) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [composeMessage, setComposeMessage] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const uploadTasks = useSyncExternalStore(
    subscribeUploadTasks,
    getUploadTasks,
    getServerUploadTasks,
  );
  const activeUploadPercent = uploadTasks[0]?.percent ?? null;
  const [viewItem, setViewItem] = useState<AcademicTeachingMaterialListRow | null>(null);
  const [editItem, setEditItem] = useState<AcademicTeachingMaterialListRow | null>(null);
  const [publishId, setPublishId] = useState<string | null>(null);
  const [unpublishId, setUnpublishId] = useState<string | null>(null);
  const [archiveId, setArchiveId] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);

  const [subjectId, setSubjectId] = useState("");
  const [scopeKey, setScopeKey] = useState("");
  const [selectedAssignmentIds, setSelectedAssignmentIds] = useState<string[]>([]);
  const [searchDraft, setSearchDraft] = useState(data.q);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const subjectChoices = useMemo(() => {
    const map = new Map<string, string>();
    for (const row of data.assignmentOptions) {
      if (!map.has(row.subjectId)) {
        map.set(
          row.subjectId,
          row.subjectCode ? `${row.subjectName} (${row.subjectCode})` : row.subjectName,
        );
      }
    }
    return [...map.entries()].map(([value, label]) => ({ value, label }));
  }, [data.assignmentOptions]);

  const scopeChoices = useMemo(() => {
    const map = new Map<string, { label: string; programmeId: string; batchId: string; semesterId: string }>();
    for (const row of data.assignmentOptions) {
      if (subjectId && row.subjectId !== subjectId) continue;
      const key = `${row.programmeId}|${row.batchId}|${row.semesterId}`;
      if (!map.has(key)) {
        map.set(key, {
          label: `${row.programmeName} · ${row.batchName} · ${row.semesterName}`,
          programmeId: row.programmeId,
          batchId: row.batchId,
          semesterId: row.semesterId,
        });
      }
    }
    return [...map.entries()].map(([value, meta]) => ({ value, ...meta }));
  }, [data.assignmentOptions, subjectId]);

  const sectionChoices = useMemo(() => {
    const [programmeId, batchId, semesterId] = scopeKey.split("|");
    return data.assignmentOptions.filter(
      (row) =>
        row.subjectId === subjectId &&
        row.programmeId === programmeId &&
        row.batchId === batchId &&
        row.semesterId === semesterId,
    );
  }, [data.assignmentOptions, subjectId, scopeKey]);

  const selectedScope = scopeChoices.find((row) => row.value === scopeKey);

  const rows = useMemo<MaterialRow[]>(
    () =>
      data.items.map((item, index) => ({
        ...item,
        sno: (data.page - 1) * data.pageSize + index + 1,
      })),
    [data.items, data.page, data.pageSize],
  );

  const columns = useMemo<IssmDataTableColumn<MaterialRow>[]>(
    () => [
      { key: "sno", label: "S.No", getValue: (row) => String(row.sno) },
      {
        key: "date",
        label: "Date",
        getValue: (row) =>
          formatDisplayDate(row.createdAt, { timeZone: data.institutionTimeZone }),
      },
      { key: "title", label: "Material title", getValue: (row) => row.title },
      { key: "subject", label: "Subject", getValue: (row) => row.subjectName },
      {
        key: "sections",
        label: "Section(s)",
        getValue: (row) => row.sectionNames.join(", "),
      },
      {
        key: "fileType",
        label: "File type",
        getValue: (row) => fileTypeLabel(row.mimeType, row.fileName),
      },
      {
        key: "status",
        label: "Publication status",
        getValue: (row) => ACADEMIC_TEACHING_MATERIAL_STATUS_LABELS[row.status],
      },
      { key: "actions", label: "Actions", sortable: false, getValue: () => "" },
    ],
    [data.institutionTimeZone],
  );

  function pushQuery(patch: {
    page?: number;
    pageSize?: number;
    q?: string;
    status?: FacultyTeachingMaterialsPageData["status"];
    subjectId?: FacultyTeachingMaterialsPageData["subjectId"];
  }) {
    const href = teachingMaterialsListHref(data.listBasePath, {
      page: patch.page ?? data.page,
      pageSize: patch.pageSize ?? data.pageSize,
      q: patch.q ?? data.q,
      status: patch.status ?? data.status,
      subjectId: patch.subjectId ?? data.subjectId,
    });
    router.push(href);
  }

  async function openDownload(materialId: string) {
    setActionMessage(null);
    const result = await getAcademicTeachingMaterialDownloadUrlAction(materialId);
    if (!result.ok) {
      setActionMessage(result.message);
      return;
    }
    window.open(result.url, "_blank", "noopener,noreferrer");
  }

  function clearSelectedFile() {
    setSelectedFile(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  async function submitUpload(publish: boolean) {
    setComposeMessage(null);
    if (!subjectId || !selectedScope || selectedAssignmentIds.length === 0) {
      setComposeMessage("Select subject, class scope, and at least one section.");
      return;
    }
    const form = document.getElementById("teaching-material-upload-form") as HTMLFormElement | null;
    if (!form) return;
    if (!selectedFile || selectedFile.size <= 0) {
      setComposeMessage("A file is required.");
      return;
    }

    const formData = new FormData(form);
    formData.set("file", selectedFile);
    formData.set("category", "LECTURE_NOTES");
    formData.set("subjectId", subjectId);
    formData.set("programmeId", selectedScope.programmeId);
    formData.set("batchId", selectedScope.batchId);
    formData.set("semesterId", selectedScope.semesterId);
    formData.delete("assignmentIds");
    for (const id of selectedAssignmentIds) formData.append("assignmentIds", id);
    formData.set("publish", publish ? "1" : "0");

    setUploading(true);
    try {
      const response = await uploadWithProgress(
        "/api/academics/teaching-materials/upload",
        formData,
      );
      const payload = (await response.json().catch(() => null)) as {
        ok?: boolean;
        message?: string;
      } | null;
      if (!response.ok || !payload?.ok) {
        setComposeMessage(payload?.message || "Upload failed.");
        return;
      }
      setComposeMessage(payload.message || (publish ? "Published." : "Draft saved."));
      setSelectedAssignmentIds([]);
      form.reset();
      clearSelectedFile();
      setSubjectId("");
      setScopeKey("");
      router.refresh();
    } catch {
      setComposeMessage("Upload failed. Check your connection and try again.");
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="space-y-4">
      {data.loadError ? (
        <div className="rounded-md border border-destructive/30 bg-white px-3 py-3">
          <p className="text-[13px] font-semibold text-destructive">Unable to load teaching materials</p>
          <p className="mt-1 text-[13px] text-muted-foreground">{data.loadError}</p>
        </div>
      ) : null}

      {data.message && !data.loadError ? (
        <div
          role="status"
          data-persistence={data.persistence}
          className={
            data.persistence === "UNAVAILABLE" || data.persistence === "NOT_CONFIGURED"
              ? "rounded-md border border-amber-300/60 bg-amber-50 px-3 py-3 text-[13px] text-[var(--issm-ink)]"
              : "rounded-md border border-[var(--issm-line)] bg-white px-3 py-3 text-[13px] text-[var(--issm-muted)]"
          }
        >
          {data.message}
        </div>
      ) : null}

      {actionMessage ? (
        <div className="rounded-md border border-[var(--issm-line)] bg-white px-3 py-2 text-[13px] text-[var(--issm-muted)]">
          {actionMessage}
        </div>
      ) : null}

      <AcademicsDeskKpiChips
        ariaLabel="Teaching materials summary"
        items={[
          { key: "total", label: "Total", value: data.kpis.total },
          { key: "draft", label: "Draft", value: data.kpis.draft },
          { key: "published", label: "Published", value: data.kpis.published },
          { key: "archived", label: "Archived", value: data.kpis.archived },
        ]}
      />

      {data.uploadEnabled ? (
        <form
          id="teaching-material-upload-form"
          className="space-y-2 rounded-md border border-[var(--issm-line)] bg-white p-3 text-[13px]"
          onSubmit={(event) => event.preventDefault()}
        >
          <div>
            <p className="m-0 font-medium text-[var(--issm-ink)]">Upload teaching material</p>
            <p className="m-0 mt-0.5 text-[12px] text-[var(--issm-muted)]">
              Assigned students only · Max {ACADEMIC_TEACHING_MATERIALS_MAX_FILE_SIZE_MB} MB · PDF /
              Word / PowerPoint / text / JPEG / PNG
            </p>
          </div>
          <label className="grid gap-1">
            <span>Material title</span>
            <input name="title" required maxLength={200} className="rounded border px-2 py-1.5" />
          </label>
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="grid gap-1">
              <span>Assigned subject</span>
              <select
                className="rounded border px-2 py-1.5"
                value={subjectId}
                onChange={(event) => {
                  setSubjectId(event.target.value);
                  setScopeKey("");
                  setSelectedAssignmentIds([]);
                }}
                required
              >
                <option value="">Select subject</option>
                {subjectChoices.map((row) => (
                  <option key={row.value} value={row.value}>
                    {row.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid gap-1">
              <span>Assigned class</span>
              <select
                className="rounded border px-2 py-1.5"
                value={scopeKey}
                onChange={(event) => {
                  setScopeKey(event.target.value);
                  setSelectedAssignmentIds([]);
                }}
                required
                disabled={!subjectId}
              >
                <option value="">Programme · Batch · Semester</option>
                {scopeChoices.map((row) => (
                  <option key={row.value} value={row.value}>
                    {row.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <fieldset className="grid gap-1">
            <legend className="text-[13px]">Section</legend>
            <div className="flex flex-wrap gap-1.5">
              {sectionChoices.length === 0 ? (
                <span className="text-[12px] text-[var(--issm-muted)]">
                  {scopeKey ? "No sections for this class." : "Select subject and class first."}
                </span>
              ) : (
                sectionChoices.map((row) => {
                  const checked = selectedAssignmentIds.includes(row.assignmentId);
                  return (
                    <label
                      key={row.assignmentId}
                      className="inline-flex items-center gap-1.5 rounded border border-[var(--issm-line)] px-2 py-1"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => {
                          setSelectedAssignmentIds((prev) =>
                            checked
                              ? prev.filter((id) => id !== row.assignmentId)
                              : [...prev, row.assignmentId],
                          );
                        }}
                      />
                      <span>{row.sectionName}</span>
                    </label>
                  );
                })
              )}
            </div>
          </fieldset>
          <label className="grid gap-1">
            <span>
              Description <span className="font-normal text-[var(--issm-muted)]">(optional)</span>
            </span>
            <textarea name="description" maxLength={5000} rows={2} className="rounded border px-2 py-1.5" />
          </label>
          <div className="grid gap-1.5">
            <span>File</span>
            <input
              ref={fileInputRef}
              name="file"
              type="file"
              accept=".pdf,.doc,.docx,.ppt,.pptx,.txt,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
              className="sr-only"
              onChange={(event) => {
                const next = event.target.files?.[0] ?? null;
                setSelectedFile(next);
                setComposeMessage(null);
              }}
            />
            {!selectedFile ? (
              <Button
                type="button"
                size="compact"
                variant="outline"
                disabled={uploading || pending}
                className="w-fit gap-1.5"
                onClick={() => fileInputRef.current?.click()}
              >
                <FolderOpen className="h-4 w-4" aria-hidden />
                Choose File
              </Button>
            ) : (
              <div className="flex flex-wrap items-center gap-2 rounded-md border border-[var(--issm-line)] bg-[#f7f8fb] px-2.5 py-2">
                <FolderOpen className="h-4 w-4 shrink-0 text-[var(--issm-muted)]" aria-hidden />
                <div className="min-w-0 flex-1">
                  <p className="m-0 truncate font-medium text-[var(--issm-ink)]">{selectedFile.name}</p>
                  <p className="m-0 text-[12px] text-[var(--issm-muted)]">
                    {formatFileSize(selectedFile.size)}
                  </p>
                </div>
                <Button
                  type="button"
                  size="compact"
                  variant="outline"
                  disabled={uploading}
                  onClick={() => fileInputRef.current?.click()}
                >
                  Replace
                </Button>
                <Button
                  type="button"
                  size="compact"
                  variant="outline"
                  disabled={uploading}
                  aria-label="Remove file"
                  className="px-2"
                  onClick={() => {
                    clearSelectedFile();
                    setComposeMessage(null);
                  }}
                >
                  <X className="h-4 w-4" aria-hidden />
                </Button>
              </div>
            )}
          </div>
          {uploading ? (
            <div className="space-y-1" role="status" aria-live="polite">
              <div className="flex items-center justify-between text-[12px] text-[var(--issm-muted)]">
                <span>Uploading…</span>
                <span className="tabular-nums">
                  {activeUploadPercent != null ? `${activeUploadPercent}%` : "…"}
                </span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-[var(--issm-line)]">
                <div
                  className="h-full rounded-full bg-[var(--issm-ink)] transition-[width] duration-150"
                  style={{
                    width:
                      activeUploadPercent != null
                        ? `${Math.max(0, Math.min(100, activeUploadPercent))}%`
                        : "30%",
                  }}
                />
              </div>
            </div>
          ) : null}
          {composeMessage ? (
            <p
              role="status"
              className={`m-0 text-[12px] ${
                /fail|required|invalid|error|unable|exceed|unsupported/i.test(composeMessage)
                  ? "text-destructive"
                  : "text-emerald-700"
              }`}
            >
              {composeMessage}
            </p>
          ) : null}
          <div className="flex flex-wrap gap-2 pt-0.5">
            <Button
              type="button"
              size="compact"
              variant="outline"
              loading={uploading}
              disabled={uploading || pending}
              onClick={() => void submitUpload(false)}
            >
              Save Draft
            </Button>
            <Button
              type="button"
              size="compact"
              loading={uploading}
              disabled={uploading || pending}
              onClick={() => void submitUpload(true)}
            >
              Publish to Students
            </Button>
          </div>
        </form>
      ) : (
        <p className="text-[13px] text-[var(--issm-muted)]">
          Upload requires at least one active teaching assignment.
        </p>
      )}

      <div className="flex flex-wrap items-end gap-2 rounded-md border border-[var(--issm-line)] bg-white p-3 text-[13px]">
        <label className="grid gap-1">
          <span>Search</span>
          <input
            className="rounded border px-2 py-1"
            value={searchDraft}
            onChange={(event) => setSearchDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                pushQuery({ page: 1, q: searchDraft.trim() });
              }
            }}
            placeholder="Title or file name"
          />
        </label>
        <label className="grid gap-1">
          <span>Status</span>
          <select
            className="rounded border px-2 py-1"
            value={data.status}
            onChange={(event) =>
              pushQuery({
                page: 1,
                status: event.target.value as FacultyTeachingMaterialsPageData["status"],
              })
            }
          >
            <option value="ALL">All</option>
            {data.statuses.map((row) => (
              <option key={row.value} value={row.value}>
                {row.label}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1">
          <span>Subject</span>
          <select
            className="rounded border px-2 py-1"
            value={data.subjectId}
            onChange={(event) =>
              pushQuery({
                page: 1,
                subjectId: event.target.value as FacultyTeachingMaterialsPageData["subjectId"],
              })
            }
          >
            <option value="ALL">All subjects</option>
            {data.subjectFilterOptions.map((row) => (
              <option key={row.value} value={row.value}>
                {row.label}
              </option>
            ))}
          </select>
        </label>
        <Button
          type="button"
          size="compact"
          variant="outline"
          onClick={() => pushQuery({ page: 1, q: searchDraft.trim() })}
        >
          Apply
        </Button>
      </div>

      <IssmDataTable
        tableId="faculty-teaching-materials-list"
        className="lead-desk-datatable"
        columnSort={false}
        rows={rows}
        columns={columns}
        getRowKey={(row) => row.id}
        searchPlaceholder="Search…"
        emptyMessage="No teaching materials yet. Upload a draft above, then publish to assigned students."
        tableClassName="min-w-[960px]"
        mode="server"
        serverPage={data.page}
        serverPageSize={data.pageSize}
        serverTotal={data.total}
        serverSearch={data.q}
        onServerQueryChange={(next) => {
          pushQuery({
            page: next.page,
            pageSize: next.pageSize,
            q: next.search,
          });
        }}
        renderRow={(item) => (
          <>
            <td className="px-3 py-2 tabular-nums">{item.sno}</td>
            <td className="px-3 py-2">
              {formatDisplayDate(item.createdAt, { timeZone: data.institutionTimeZone })}
            </td>
            <td className="px-3 py-2">
              <div className="font-medium text-[var(--issm-ink)]">{item.title}</div>
              {item.description ? (
                <div className="line-clamp-1 text-[12px] text-[var(--issm-muted)]">{item.description}</div>
              ) : null}
            </td>
            <td className="px-3 py-2">{item.subjectName}</td>
            <td className="px-3 py-2">{item.sectionNames.join(", ") || "—"}</td>
            <td className="px-3 py-2">{fileTypeLabel(item.mimeType, item.fileName)}</td>
            <td className="px-3 py-2">{ACADEMIC_TEACHING_MATERIAL_STATUS_LABELS[item.status]}</td>
            <td className="academic-col-actions text-right">
              <AcademicIconActions>
                <AcademicIconAction
                  label={`View ${item.title}`}
                  icon="view"
                  data-action="VIEW"
                  onClick={() => setViewItem(item)}
                />
                <AcademicIconAction
                  label={`Download ${item.title}`}
                  icon="download"
                  data-action="DOWNLOAD"
                  disabled={pending}
                  onClick={() => void openDownload(item.id)}
                />
                {item.status === "DRAFT" || item.status === "UNPUBLISHED" ? (
                  <AcademicIconAction
                    label={`Edit ${item.title}`}
                    icon="edit"
                    data-action="EDIT"
                    disabled={pending}
                    onClick={() => setEditItem(item)}
                  />
                ) : null}
                {item.status === "DRAFT" || item.status === "UNPUBLISHED" ? (
                  <AcademicIconAction
                    label={`Publish ${item.title}`}
                    icon="publish"
                    data-action="PUBLISH"
                    disabled={pending}
                    onClick={() => setPublishId(item.id)}
                  />
                ) : null}
                {item.status === "PUBLISHED" ? (
                  <AcademicIconAction
                    label={`Unpublish ${item.title}`}
                    icon="disable"
                    data-action="UNPUBLISH"
                    disabled={pending}
                    onClick={() => setUnpublishId(item.id)}
                  />
                ) : null}
                {item.status !== "ARCHIVED" ? (
                  <AcademicIconAction
                    label={`Archive ${item.title}`}
                    icon="archive"
                    data-action="ARCHIVE"
                    disabled={pending}
                    onClick={() => setArchiveId(item.id)}
                  />
                ) : null}
              </AcademicIconActions>
            </td>
          </>
        )}
      />

      {viewItem ? (
        <AcademicsLargeModal
          title={viewItem.title}
          subtitle={viewItem.subjectName}
          onClose={() => setViewItem(null)}
          footer={
            <Button type="button" size="compact" variant="outline" onClick={() => setViewItem(null)}>
              Close
            </Button>
          }
        >
          <p className="whitespace-pre-wrap text-[14px] text-[var(--issm-ink)]">
            {viewItem.description || "No description."}
          </p>
          <p className="mt-3 text-[12px] text-[var(--issm-muted)]">
            Status: {ACADEMIC_TEACHING_MATERIAL_STATUS_LABELS[viewItem.status]} · Sections:{" "}
            {viewItem.sectionNames.join(", ") || "—"} · File: {viewItem.fileName}
          </p>
        </AcademicsLargeModal>
      ) : null}

      {editItem ? (
        <AcademicsLargeModal
          title={`Edit ${editItem.title}`}
          subtitle="Draft / unpublished only"
          onClose={() => setEditItem(null)}
          footer={null}
        >
          <form
            className="space-y-2 text-[13px]"
            action={(formData) => {
              formData.set("materialId", editItem.id);
              startTransition(async () => {
                const result = await updateAcademicTeachingMaterialDraftAction(formData);
                if (result?.ok === false) {
                  setActionMessage(result.message);
                  return;
                }
                setEditItem(null);
                router.refresh();
              });
            }}
          >
            <input type="hidden" name="category" value={editItem.category} />
            <label className="grid gap-1">
              <span>Material title</span>
              <input
                name="title"
                required
                maxLength={200}
                defaultValue={editItem.title}
                className="rounded border px-2 py-1.5"
              />
            </label>
            <label className="grid gap-1">
              <span>
                Description <span className="font-normal text-[var(--issm-muted)]">(optional)</span>
              </span>
              <textarea
                name="description"
                maxLength={5000}
                rows={3}
                defaultValue={editItem.description ?? ""}
                className="rounded border px-2 py-1.5"
              />
            </label>
            <div className="flex justify-end gap-2">
              <Button type="button" size="compact" variant="outline" onClick={() => setEditItem(null)}>
                Cancel
              </Button>
              <Button type="submit" size="compact" loading={pending}>
                Save changes
              </Button>
            </div>
          </form>
        </AcademicsLargeModal>
      ) : null}

      {publishId ? (
        <AcademicConfirmDialog
          title="Publish to students?"
          message="Students in the targeted sections will see this material and may be notified."
          confirmLabel="Publish"
          pending={pending}
          onClose={() => setPublishId(null)}
          onConfirm={() => {
            startTransition(async () => {
              const result = await publishAcademicTeachingMaterialAction(publishId);
              if (result?.ok === false) setActionMessage(result.message);
              setPublishId(null);
            });
          }}
        />
      ) : null}

      {unpublishId ? (
        <AcademicConfirmDialog
          title="Unpublish material?"
          message="Students will no longer see this material until you publish again."
          confirmLabel="Unpublish"
          pending={pending}
          onClose={() => setUnpublishId(null)}
          onConfirm={() => {
            startTransition(async () => {
              const result = await unpublishAcademicTeachingMaterialAction(unpublishId);
              if (result?.ok === false) setActionMessage(result.message);
              setUnpublishId(null);
            });
          }}
        />
      ) : null}

      {archiveId ? (
        <AcademicConfirmDialog
          title="Archive material?"
          message="Archived materials stay in your list but are not shown to students."
          confirmLabel="Archive"
          destructive
          pending={pending}
          onClose={() => setArchiveId(null)}
          onConfirm={() => {
            startTransition(async () => {
              const result = await archiveAcademicTeachingMaterialAction(archiveId);
              if (result?.ok === false) setActionMessage(result.message);
              setArchiveId(null);
            });
          }}
        />
      ) : null}
    </div>
  );
}
