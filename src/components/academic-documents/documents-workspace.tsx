"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AcademicIconAction,
  AcademicIconActions,
} from "@/components/academic/academic-icon-action";
import {
  DataTablePagination,
  DataTableSearch,
  TableHeaderFilter,
} from "@/components/data-table";
import {
  documentsListHref,
  type DocumentsListQuery,
} from "@/lib/academic/documents-list-query";
import { AcademicConfirmDialog } from "@/components/academic/academic-confirm-dialog";
import { AcademicsLargeModal } from "@/components/academic/academic-dialog";
import {
  academicFeedbackMessage,
  useAcademicToast,
} from "@/components/academic/academic-toast";
import { Button } from "@/components/ui/button";
import type { DocumentsPageData } from "@/server/services/academic-documents/workspace";
import {
  ACADEMIC_DOCUMENT_OWNER_TYPES,
  ACADEMIC_DOCUMENT_STATUSES,
} from "@/types/academic-documents";
import {
  ACADEMIC_DOCUMENT_CATEGORY_LABELS,
  ACADEMIC_DOCUMENT_STATUS_LABELS,
  ACADEMIC_DOCUMENTS_MAX_FILE_SIZE_MB,
  type AcademicDocumentCategory,
} from "@/types/academic-documents";
import {
  archiveAcademicDocumentAction,
  getAcademicDocumentDownloadUrlAction,
  uploadAcademicDocumentAction,
} from "@/server/actions/academic-documents";

export function DocumentsWorkspace(
  data: DocumentsPageData & {
    initialOwnerKey?: string;
  },
) {
  const router = useRouter();
  const toast = useAcademicToast();
  const [pending, startTransition] = useTransition();
  const listQuery: DocumentsListQuery = {
    page: data.page,
    pageSize: data.pageSize,
    q: data.q,
    category: data.category,
    status: data.status,
    ownerType: data.ownerType,
    ownerKey: data.ownerKey,
  };
  const pageCount = Math.max(1, Math.ceil(data.total / data.pageSize));
  const hasListFilters =
    Boolean(data.q) ||
    data.category !== "ALL" ||
    data.status !== "ALL" ||
    data.ownerType !== "ALL" ||
    Boolean(data.ownerKey);

  function hrefFor(patch: Partial<DocumentsListQuery>) {
    return documentsListHref(data.listBasePath, listQuery, patch);
  }
  const [uploadMessage, setUploadMessage] = useState<string | null>(null);
  const [archiveId, setArchiveId] = useState<string | null>(null);
  const [viewItem, setViewItem] = useState<DocumentsPageData["items"][number] | null>(null);
  const ownerOptions = useMemo(() => data.ownerOptions ?? [], [data.ownerOptions]);
  const [ownerKey, setOwnerKey] = useState(String(data.initialOwnerKey ?? "").trim());
  const unavailable = data.persistence !== "READY";
  const selfOwner = data.selfOwner;
  const selfUpload = Boolean(selfOwner);
  const selectedOwner = useMemo(
    () => ownerOptions.find((row) => `${row.ownerType}:${row.ownerProfileId}` === ownerKey) ?? null,
    [ownerKey, ownerOptions],
  );

  return (
    <div className="space-y-4">
      {data.loadError ? (
        <div className="rounded-md border border-destructive/30 bg-white px-3 py-3">
          <p className="text-[13px] font-semibold text-destructive">Unable to load documents</p>
          <p className="mt-1 text-[13px] text-muted-foreground">{data.loadError}</p>
        </div>
      ) : null}

      {data.message && !data.loadError ? (
        <div
          role="status"
          data-persistence={data.persistence}
          className="rounded-md border border-[var(--issm-line)] bg-white px-3 py-3 text-[13px] text-[var(--issm-muted)]"
        >
          {data.message}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-[18px] font-semibold text-[var(--issm-ink)]">Documents</h1>
          <p className="text-[13px] text-[var(--issm-muted)]">
            Academic documents for students and faculty. Max {ACADEMIC_DOCUMENTS_MAX_FILE_SIZE_MB} MB ·
            PDF / JPEG / PNG.
          </p>
        </div>
      </div>

      {data.uploadEnabled ? (
        <form
          className="space-y-2 rounded-md border border-[var(--issm-line)] bg-white p-3 text-[13px]"
          action={(formData) => {
            startTransition(async () => {
              setUploadMessage(null);
              if (!selfUpload && selectedOwner) {
                formData.set("ownerType", selectedOwner.ownerType);
                formData.set("ownerProfileId", selectedOwner.ownerProfileId);
              }
              const result = await uploadAcademicDocumentAction(formData);
              if (result.ok) {
                setUploadMessage("Document uploaded successfully.");
                toast.success("Document uploaded successfully.");
              } else {
                const lower = (result.message ?? "").toLowerCase();
                const msg = lower.includes("type") || lower.includes("unsupported")
                  ? "Unsupported file type."
                  : lower.includes("size") || lower.includes("large") || lower.includes("exceed")
                    ? "File exceeds the allowed size."
                    : academicFeedbackMessage(result.message, "Upload failed. Please try again.");
                setUploadMessage(msg);
                toast.error(msg);
              }
            });
          }}
        >
          <p className="font-medium text-[var(--issm-ink)]">Upload document</p>
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="grid gap-1">
              <span>Title</span>
              <input name="title" required className="rounded border px-2 py-1" />
            </label>
            <label className="grid gap-1">
              <span>Category</span>
              <select name="category" required className="rounded border px-2 py-1" defaultValue="">
                <option value="" disabled>
                  Select category
                </option>
                {data.categories.map((category) => (
                  <option key={category.value} value={category.value}>
                    {category.label}
                  </option>
                ))}
              </select>
            </label>
            {selfUpload && selfOwner ? (
              <>
                <input type="hidden" name="ownerType" value={selfOwner.ownerType} />
                <input type="hidden" name="ownerProfileId" value={selfOwner.ownerProfileId} />
                <p className="sm:col-span-2 text-[12px] text-[var(--issm-muted)]" data-owner-mode="self">
                  Owner: {selfOwner.label} (your profile)
                </p>
              </>
            ) : (
              <label className="grid gap-1 sm:col-span-2">
                <span>Owner</span>
                <select
                  required
                  className="rounded border px-2 py-1"
                  value={ownerKey}
                  onChange={(event) => setOwnerKey(event.target.value)}
                  data-owner-mode="picker"
                >
                  <option value="" disabled>
                    Select student or faculty
                  </option>
                  {ownerOptions.map((option) => (
                    <option
                      key={`${option.ownerType}:${option.ownerProfileId}`}
                      value={`${option.ownerType}:${option.ownerProfileId}`}
                    >
                      {option.label}
                    </option>
                  ))}
                </select>
                {ownerOptions.length === 0 ? (
                  <span className="text-[11px] text-[var(--issm-muted)]">
                    No active student/faculty profiles are available to attach a document.
                  </span>
                ) : null}
              </label>
            )}
            <label className="grid gap-1 sm:col-span-2">
              <span>File</span>
              <input name="file" type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/*" required />
            </label>
          </div>
          {uploadMessage ? (
            <p role="status" className="text-[13px] text-[var(--issm-muted)]">
              {uploadMessage}
            </p>
          ) : null}
          <div className="flex justify-end">
            <Button
              type="submit"
              disabled={
                pending ||
                (selfUpload && !selfOwner) ||
                (!selfUpload && (!selectedOwner || ownerOptions.length === 0))
              }
            >
              {pending ? "Uploading…" : "Upload document"}
            </Button>
          </div>
        </form>
      ) : (
        <p className="text-[13px] text-[var(--issm-muted)]" data-upload-state="disabled">
          Upload is disabled until Academic Documents storage is configured.
        </p>
      )}

      {!data.loadError ? (
        <DataTableSearch
          key={data.q}
          value={data.q}
          label="Search documents"
          placeholder="Title or file name"
          onChange={(next) => router.push(hrefFor({ q: next, page: 1 }))}
          loading={pending}
          className="max-w-md"
        />
      ) : null}

      {!data.loadError && data.items.length === 0 ? (
        <p className="py-6 text-[13px] text-muted-foreground" data-empty-state="none">
          {hasListFilters
            ? "No documents match this search or filter."
            : data.uploadEnabled
              ? selfUpload
                ? "No documents yet. Upload a document above for your profile."
                : "No documents yet. Upload a document above for the selected owner."
              : "No academic documents in your scope yet."}
        </p>
      ) : null}

      {!data.loadError && data.items.length > 0 ? (
      <div className="academic-table-wrap issm-table-scroll rounded-md border border-[var(--issm-line)] bg-white">
        <table className="academic-table w-full min-w-[720px] text-left text-[13px]">
          <thead>
            <tr className="border-b border-[var(--issm-line)] bg-white">
              <th className="px-3 py-2 font-semibold">Title</th>
              <th className="px-3 py-2 font-semibold">
                <TableHeaderFilter
                  label="Category"
                  value={data.category}
                  options={data.categories.map((category) => ({
                    value: category.value,
                    label: category.label,
                  }))}
                  onChange={(value) => {
                    router.push(
                      hrefFor({
                        category: value as DocumentsListQuery["category"],
                        page: 1,
                      }),
                    );
                  }}
                />
              </th>
              <th className="px-3 py-2 font-semibold">
                {data.role === "ACADEMIC_ADMIN" || data.role === "FACULTY_COORDINATOR" ? (
                  <TableHeaderFilter
                    label="Owner type"
                    value={data.ownerType}
                    options={ACADEMIC_DOCUMENT_OWNER_TYPES.map((value) => ({
                      value,
                      label: value === "STUDENT" ? "Student" : "Faculty",
                    }))}
                    onChange={(value) => {
                      router.push(
                        hrefFor({
                          ownerType: value as DocumentsListQuery["ownerType"],
                          page: 1,
                        }),
                      );
                    }}
                  />
                ) : (
                  "Owner"
                )}
              </th>
              <th className="px-3 py-2 font-semibold">
                <TableHeaderFilter
                  label="Status"
                  value={data.status}
                  options={ACADEMIC_DOCUMENT_STATUSES.map((value) => ({
                    value,
                    label: ACADEMIC_DOCUMENT_STATUS_LABELS[value],
                  }))}
                  onChange={(value) => {
                    router.push(
                      hrefFor({
                        status: value as DocumentsListQuery["status"],
                        page: 1,
                      }),
                    );
                  }}
                />
              </th>
              <th className="px-3 py-2 font-semibold text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
              {data.items.map((item) => (
                <tr key={item.id} className="border-b border-[var(--issm-line)]">
                  <td className="px-3 py-2">{item.title}</td>
                  <td className="px-3 py-2">
                    {ACADEMIC_DOCUMENT_CATEGORY_LABELS[item.category as AcademicDocumentCategory] ??
                      item.category}
                  </td>
                  <td className="px-3 py-2">
                    {item.ownerType}
                    {selfOwner && item.ownerProfileId === selfOwner.ownerProfileId
                      ? " · You"
                      : ""}
                  </td>
                  <td className="px-3 py-2">{ACADEMIC_DOCUMENT_STATUS_LABELS[item.status]}</td>
                  <td className="px-3 py-2 text-right">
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
                        disabled={unavailable || pending}
                        data-action="DOWNLOAD"
                        onClick={() => {
                          startTransition(async () => {
                            const result = await getAcademicDocumentDownloadUrlAction(item.id);
                            if (result.ok && result.url) {
                              window.open(result.url, "_blank", "noopener,noreferrer");
                            }
                          });
                        }}
                      />
                      {data.canArchive && item.status === "ACTIVE" ? (
                        <AcademicIconAction
                          label={`Archive ${item.title}`}
                          icon="archive"
                          disabled={pending}
                          data-action="ARCHIVE"
                          onClick={() => setArchiveId(item.id)}
                        />
                      ) : null}
                    </AcademicIconActions>
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
      ) : null}

      {!data.loadError ? (
        <DataTablePagination
          page={data.page}
          totalPages={pageCount}
          total={data.total}
          pageSize={data.pageSize}
          pending={pending}
          getPageHref={(nextPage) => hrefFor({ page: nextPage })}
          getPageSizeHref={(size) => hrefFor({ page: 1, pageSize: size })}
        />
      ) : null}

      <details className="rounded-md border border-[var(--issm-line)] bg-white px-3 py-2 text-[13px]">
        <summary className="cursor-pointer font-medium text-[var(--issm-ink)]">Supported categories</summary>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-[var(--issm-muted)]">
          {data.categories.map((category) => (
            <li key={category.value}>{category.label}</li>
          ))}
        </ul>
      </details>

      <p className="text-[12px] text-[var(--issm-muted)]">
        Files stay in the private Academic Documents bucket. Archive never permanently deletes storage objects.{" "}
        <Link href="." className="underline-offset-2 hover:underline">
          Refresh list
        </Link>
      </p>

      {viewItem ? (
        <AcademicsLargeModal
          title={viewItem.title}
          subtitle={
            ACADEMIC_DOCUMENT_CATEGORY_LABELS[viewItem.category as AcademicDocumentCategory] ??
            viewItem.category
          }
          onClose={() => setViewItem(null)}
          footer={
            <>
              <Button type="button" size="compact" variant="outline" onClick={() => setViewItem(null)}>
                Close
              </Button>
              <Button
                type="button"
                size="compact"
                disabled={unavailable || pending}
                onClick={() => {
                  startTransition(async () => {
                    const result = await getAcademicDocumentDownloadUrlAction(viewItem.id);
                    if (result.ok && result.url) {
                      window.open(result.url, "_blank", "noopener,noreferrer");
                    }
                  });
                }}
              >
                Download
              </Button>
            </>
          }
        >
          <dl className="grid gap-3 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-[var(--issm-muted)]">Owner</dt>
              <dd>{viewItem.ownerType}</dd>
            </div>
            <div>
              <dt className="text-[var(--issm-muted)]">Status</dt>
              <dd>{ACADEMIC_DOCUMENT_STATUS_LABELS[viewItem.status]}</dd>
            </div>
          </dl>
        </AcademicsLargeModal>
      ) : null}

      {archiveId ? (
        <AcademicConfirmDialog
          title="Archive document?"
          message="The document will be archived and hidden from active lists. Storage is not permanently deleted."
          confirmLabel="Archive"
          destructive
          pending={pending}
          onClose={() => setArchiveId(null)}
          onConfirm={() => {
            startTransition(async () => {
              const result = await archiveAcademicDocumentAction(archiveId);
              setArchiveId(null);
              if (result.ok) {
                toast.success("Document removed successfully.");
              } else {
                toast.error(
                  academicFeedbackMessage(result.message, "Unable to remove document. Please try again."),
                );
              }
            });
          }}
        />
      ) : null}
    </div>
  );
}
