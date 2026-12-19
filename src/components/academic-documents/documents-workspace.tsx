"use client";
import { formatDisplayDate } from "@/lib/datetime/display-format";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AcademicIconAction,
  AcademicIconActions,
} from "@/components/academic/academic-icon-action";
import { IssmDataTable } from "@/components/datatable/issm-data-table";
import type { IssmDataTableColumn, IssmDataTableSortState } from "@/lib/datatable/initialize-datatable";
import {
  DOCUMENT_LIBRARY_GROUP_LABELS,
  DOCUMENT_LIBRARY_GROUPS,
  documentLibraryGroupForCategory,
  type DocumentLibraryGroup,
} from "@/lib/academic/documents-category-groups";
import {
  documentsListHref,
  type DocumentsListQuery,
} from "@/lib/academic/documents-list-query";
import {
  SoftDeskPageCache,
  buildSoftDeskPageKey,
  softReplaceUrl,
} from "@/lib/academics/soft-desk-page-cache";
import { isLocalDemoRecordId, LOCAL_DEMO_BANNER } from "@/lib/academic/local-demo";
import { AcademicConfirmDialog } from "@/components/academic/academic-confirm-dialog";
import { AcademicsLargeModal } from "@/components/academic/academic-dialog";
import {
  academicFeedbackMessage,
  useAcademicToast,
} from "@/components/academic/academic-toast";
import { Button } from "@/components/ui/button";
import type { DocumentsPageData } from "@/server/services/academic-documents/workspace";
import {
  ACADEMIC_DOCUMENT_STATUS_LABELS,
  ACADEMIC_DOCUMENTS_MAX_FILE_SIZE_MB,
  type AcademicDocumentCategory,
} from "@/types/academic-documents";
import {
  ACADEMIC_DOCUMENT_CATEGORY_LABELS,
} from "@/types/academic-documents";
import {
  archiveAcademicDocumentAction,
  getAcademicDocumentDownloadUrlAction,
  uploadAcademicDocumentAction,
} from "@/server/actions/academic-documents";
import { cn } from "@/lib/utils";

type DocumentRow = DocumentsPageData["items"][number];

function fileTypeLabel(mimeType: string, fileName: string) {
  if (mimeType === "application/pdf" || fileName.toLowerCase().endsWith(".pdf")) return "PDF";
  if (mimeType === "image/jpeg" || /\.jpe?g$/i.test(fileName)) return "JPEG";
  if (mimeType === "image/png" || fileName.toLowerCase().endsWith(".png")) return "PNG";
  return mimeType || "File";
}

function formatUploadedAt(iso: string) {
  try {
    return formatDisplayDate(iso);
  } catch {
    return iso;
  }
}

export function DocumentsWorkspace(
  data: DocumentsPageData & {
    initialOwnerKey?: string;
    /** When true, suppress the page H1 (parent already owns chrome). Prefer false for library. */
    embedded?: boolean;
    /** Hide library chrome when a parent ComplianceHub is showing a non-repository tab. */
    hideLibraryChrome?: boolean;
    deskAuthKey?: string;
  },
) {
  const router = useRouter();
  const toast = useAcademicToast();
  const [pending, startTransition] = useTransition();
  const demoPreview = Boolean(data.demoPreview);
  const deskAuthKey = data.deskAuthKey ?? "session";
  const [liveItems, setLiveItems] = useState(data.items);
  const [liveTotal, setLiveTotal] = useState(data.total);
  const [liveQuery, setLiveQuery] = useState<DocumentsListQuery>({
    page: data.page,
    pageSize: data.pageSize,
    q: data.q,
    category: data.category,
    group: data.group ?? "ALL",
    status: data.status,
    ownerType: data.ownerType,
    ownerKey: data.ownerKey,
    sort: data.sort ?? "uploaded_desc",
  });
  const [jsonPending, setJsonPending] = useState(false);
  const pageCacheRef = useRef(new SoftDeskPageCache<DocumentRow>({ ttlMs: 120_000, maxEntries: 32 }));
  const hydratedSnapRef = useRef<unknown>(null);
  useEffect(() => {
    const cache = pageCacheRef.current;
    return () => {
      cache.dispose();
    };
  }, []);
  const abortRef = useRef<AbortController | null>(null);
  const fetchGenRef = useRef(0);
  const [serverSnap, setServerSnap] = useState({
    items: data.items,
    total: data.total,
    page: data.page,
    pageSize: data.pageSize,
    q: data.q,
    category: data.category,
    group: data.group,
    status: data.status,
    ownerType: data.ownerType,
    ownerKey: data.ownerKey,
    sort: data.sort,
  });
  if (
    data.items !== serverSnap.items ||
    data.total !== serverSnap.total ||
    data.page !== serverSnap.page ||
    data.pageSize !== serverSnap.pageSize ||
    data.q !== serverSnap.q ||
    data.category !== serverSnap.category ||
    data.group !== serverSnap.group ||
    data.status !== serverSnap.status ||
    data.ownerType !== serverSnap.ownerType ||
    data.ownerKey !== serverSnap.ownerKey ||
    data.sort !== serverSnap.sort
  ) {
    setServerSnap({
      items: data.items,
      total: data.total,
      page: data.page,
      pageSize: data.pageSize,
      q: data.q,
      category: data.category,
      group: data.group,
      status: data.status,
      ownerType: data.ownerType,
      ownerKey: data.ownerKey,
      sort: data.sort,
    });
    setLiveItems(data.items);
    setLiveTotal(data.total);
    setLiveQuery({
      page: data.page,
      pageSize: data.pageSize,
      q: data.q,
      category: data.category,
      group: data.group ?? "ALL",
      status: data.status,
      ownerType: data.ownerType,
      ownerKey: data.ownerKey,
      sort: data.sort ?? "uploaded_desc",
    });
  }
  useEffect(() => {
    const cache = pageCacheRef.current;
    cache.bindAuthKey(deskAuthKey);
    if (hydratedSnapRef.current !== null && hydratedSnapRef.current !== serverSnap) {
      cache.clear();
    }
    hydratedSnapRef.current = serverSnap;
    const initialQuery: DocumentsListQuery = {
      page: serverSnap.page,
      pageSize: serverSnap.pageSize,
      q: serverSnap.q,
      category: serverSnap.category,
      group: serverSnap.group ?? "ALL",
      status: serverSnap.status,
      ownerType: serverSnap.ownerType,
      ownerKey: serverSnap.ownerKey,
      sort: serverSnap.sort ?? "uploaded_desc",
    };
    const key = buildSoftDeskPageKey(
      { authKey: deskAuthKey, resource: "academics-documents-library" },
      initialQuery,
    );
    cache.set(key, {
      rows: serverSnap.items,
      total: serverSnap.total,
      totalExact: true,
    });
  }, [deskAuthKey, serverSnap]);
  const group: DocumentLibraryGroup = liveQuery.group ?? "ALL";
  const listQuery = liveQuery;
  const hasListFilters =
    Boolean(liveQuery.q) ||
    liveQuery.category !== "ALL" ||
    group !== "ALL" ||
    liveQuery.status !== "ALL" ||
    liveQuery.ownerType !== "ALL" ||
    Boolean(liveQuery.ownerKey);

  function hrefFor(patch: Partial<DocumentsListQuery>) {
    return documentsListHref(data.listBasePath, liveQuery, patch);
  }

  async function loadDocumentsJson(patch: Partial<DocumentsListQuery>) {
    const next: DocumentsListQuery = { ...liveQuery, ...patch };
    softReplaceUrl(documentsListHref(data.listBasePath, liveQuery, patch));
    const key = buildSoftDeskPageKey(
      { authKey: deskAuthKey, resource: "academics-documents-library" },
      next,
    );
    const cached = pageCacheRef.current.get(key);
    if (cached) {
      setLiveItems(cached.rows);
      setLiveTotal(cached.total);
      setLiveQuery(next);
      return;
    }
    abortRef.current?.abort();
    const abort = new AbortController();
    abortRef.current = abort;
    const gen = ++fetchGenRef.current;
    setJsonPending(true);
    try {
      const entry = await pageCacheRef.current.load(key, async () => {
        const res = await fetch("/api/academics/documents/library/page", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            role: data.role,
            listBasePath: data.listBasePath,
            ...next,
          }),
          signal: abort.signal,
          cache: "no-store",
        });
        const json = (await res.json()) as {
          ok?: boolean;
          message?: string;
          rows?: DocumentRow[];
          total?: number;
        };
        if (!res.ok || json.ok === false) {
          throw new Error(json.message || "Documents could not be loaded.");
        }
        return { rows: json.rows ?? [], total: Number(json.total ?? 0), totalExact: true };
      });
      if (gen !== fetchGenRef.current || abort.signal.aborted || !entry) return;
      setLiveItems(entry.rows);
      setLiveTotal(entry.total);
      setLiveQuery(next);
      void pageCacheRef.current.load(
        buildSoftDeskPageKey(
          { authKey: deskAuthKey, resource: "academics-documents-library" },
          { ...next, page: next.page + 1 },
        ),
        async () => {
          const res = await fetch("/api/academics/documents/library/page", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              role: data.role,
              listBasePath: data.listBasePath,
              ...next,
              page: next.page + 1,
            }),
            cache: "no-store",
          });
          const json = (await res.json()) as {
            ok?: boolean;
            rows?: DocumentRow[];
            total?: number;
          };
          if (!res.ok || json.ok === false) return null;
          return { rows: json.rows ?? [], total: Number(json.total ?? 0), totalExact: true };
        },
      );
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      if (gen !== fetchGenRef.current) return;
      startTransition(() => router.push(hrefFor(patch)));
    } finally {
      if (gen === fetchGenRef.current) setJsonPending(false);
    }
  }

  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploadMessage, setUploadMessage] = useState<string | null>(null);
  const [archiveId, setArchiveId] = useState<string | null>(null);
  const [viewItem, setViewItem] = useState<DocumentRow | null>(null);
  const ownerOptions = useMemo(() => data.ownerOptions ?? [], [data.ownerOptions]);
  const [ownerKey, setOwnerKey] = useState(String(data.initialOwnerKey ?? "").trim());
  const unavailable = data.persistence !== "READY";
  const selfOwner = data.selfOwner;
  const selfUpload = Boolean(selfOwner);
  const selectedOwner = useMemo(
    () => ownerOptions.find((row) => `${row.ownerType}:${row.ownerProfileId}` === ownerKey) ?? null,
    [ownerKey, ownerOptions],
  );

  const columns = useMemo<IssmDataTableColumn<DocumentRow>[]>(
    () => [
      { key: "name", label: "Name", sortable: true, getValue: (row) => row.title },
      {
        key: "fileType",
        label: "File type",
        sortable: true,
        getValue: (row) => fileTypeLabel(row.mimeType, row.fileName),
      },
      {
        key: "scope",
        label: "Scope / owner",
        sortable: true,
        getValue: (row) =>
          `${documentLibraryGroupForCategory(row.category as AcademicDocumentCategory)} · ${row.ownerType}`,
      },
      {
        key: "uploaded",
        label: "Uploaded",
        sortable: true,
        getValue: (row) => row.createdAt,
      },
      {
        key: "status",
        label: "Status",
        sortable: true,
        getValue: (row) => ACADEMIC_DOCUMENT_STATUS_LABELS[row.status],
      },
      { key: "actions", label: "Actions", getValue: () => "" },
    ],
    [],
  );

  function onServerQueryChange(next: {
    page: number;
    pageSize: number;
    search: string;
    sort: IssmDataTableSortState;
  }) {
    void loadDocumentsJson({
      page: next.page,
      pageSize: next.pageSize,
      q: next.search,
    });
  }

  const showChrome = !data.hideLibraryChrome;

  return (
    <div className="space-y-4">
      {showChrome && !data.embedded ? (
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-[18px] font-semibold text-[var(--issm-ink)]">Documents</h1>
            <p className="text-[13px] text-[var(--issm-muted)]">
              Academic document library for teaching materials, department files and student records.
              Max {ACADEMIC_DOCUMENTS_MAX_FILE_SIZE_MB} MB · PDF / JPEG / PNG.
            </p>
          </div>
          {data.uploadEnabled ? (
            <Button type="button" size="compact" onClick={() => setUploadOpen(true)}>
              Upload Document
            </Button>
          ) : null}
        </div>
      ) : null}

      {showChrome && data.embedded ? (
        <div className="flex flex-wrap items-center justify-end gap-2">
          {data.uploadEnabled ? (
            <Button type="button" size="compact" onClick={() => setUploadOpen(true)}>
              Upload Document
            </Button>
          ) : null}
        </div>
      ) : null}

      {demoPreview ? (
        <div
          role="status"
          data-demo-banner="documents"
          className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-[13px] font-medium text-amber-950"
        >
          {LOCAL_DEMO_BANNER}
        </div>
      ) : null}

      {data.loadError ? (
        <div className="rounded-md border border-destructive/30 bg-white px-3 py-3">
          <p className="text-[13px] font-semibold text-destructive">Unable to load documents</p>
          <p className="mt-1 text-[13px] text-muted-foreground">{data.loadError}</p>
        </div>
      ) : null}

      {data.message && !data.loadError && !demoPreview ? (
        <div
          role="status"
          data-persistence={data.persistence}
          className="rounded-md border border-[var(--issm-line)] bg-white px-3 py-3 text-[13px] text-[var(--issm-muted)]"
        >
          {data.message}
        </div>
      ) : null}

      {!data.loadError ? (
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap gap-1" role="tablist" aria-label="Document categories">
            {DOCUMENT_LIBRARY_GROUPS.map((key) => {
              const active = group === key;
              return (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  className={cn(
                    "rounded-md border px-2.5 py-1 text-[12px] font-semibold",
                    active
                      ? "border-[var(--issm-brand)] bg-[var(--issm-brand-soft)] text-[var(--issm-navy)]"
                      : "border-[var(--issm-line)] bg-white text-[var(--issm-muted)] hover:border-[var(--issm-brand)]",
                  )}
                  onClick={() =>
                    void loadDocumentsJson({
                      group: key,
                      category: "ALL",
                      page: 1,
                    })
                  }
                >
                  {DOCUMENT_LIBRARY_GROUP_LABELS[key]}
                </button>
              );
            })}
          </div>
          <label className="ml-auto grid gap-1 text-[12px]">
            <span className="font-semibold text-[var(--issm-muted)]">Upload date</span>
            <select
              className="h-[34px] rounded-md border border-[var(--issm-line)] bg-white px-2 text-[13px]"
              value={listQuery.sort}
              onChange={(event) =>
                void loadDocumentsJson({
                  sort: event.target.value as DocumentsListQuery["sort"],
                  page: 1,
                })
              }
            >
              <option value="uploaded_desc">Newest first</option>
              <option value="uploaded_asc">Oldest first</option>
            </select>
          </label>
        </div>
      ) : null}

      {!data.loadError ? (
        <IssmDataTable
          tableId="academic-documents-library"
          className="lead-desk-datatable"
          mode="server"
          columnSort={false}
          preserveDataOnLoading
          rows={liveItems}
          columns={columns}
          getRowKey={(row) => row.id}
          serverTotal={liveTotal}
          serverPage={liveQuery.page}
          serverPageSize={liveQuery.pageSize}
          serverSearch={liveQuery.q}
          onServerQueryChange={onServerQueryChange}
          loading={pending || jsonPending}
          searchPlaceholder="Search name or file"
          emptyMessage={
            hasListFilters
              ? "No documents match this search or filter."
              : data.uploadEnabled
                ? "No documents yet. Upload a document to get started."
                : "No academic documents in your scope yet."
          }
          tableClassName="min-w-[960px]"
          renderRow={(item) => {
            const isDemo = demoPreview || isLocalDemoRecordId(item.id);
            return (
              <>
                <td className="px-3 py-2 font-medium text-[var(--issm-ink)]">{item.title}</td>
                <td className="px-3 py-2">{fileTypeLabel(item.mimeType, item.fileName)}</td>
                <td className="px-3 py-2">
                  {DOCUMENT_LIBRARY_GROUP_LABELS[documentLibraryGroupForCategory(item.category)]} ·{" "}
                  {item.ownerType}
                  {selfOwner && item.ownerProfileId === selfOwner.ownerProfileId ? " · You" : ""}
                </td>
                <td className="px-3 py-2 whitespace-nowrap">{formatUploadedAt(item.createdAt)}</td>
                <td className="px-3 py-2">{ACADEMIC_DOCUMENT_STATUS_LABELS[item.status]}</td>
                <td className="px-3 py-2 text-right">
                  <AcademicIconActions>
                    <AcademicIconAction
                      label={`View ${item.title}`}
                      icon="view"
                      data-action="VIEW"
                      data-record-id={item.id}
                      onClick={() => setViewItem(item)}
                    />
                    <AcademicIconAction
                      label={
                        isDemo
                          ? `Download unavailable for demo ${item.title}`
                          : `Download ${item.title}`
                      }
                      icon="download"
                      disabled={unavailable || pending || isDemo}
                      data-action="DOWNLOAD"
                      data-record-id={item.id}
                      onClick={() => {
                        if (isDemo) {
                          toast.error("Demo rows have no storage file. Download is disabled.");
                          return;
                        }
                        startTransition(async () => {
                          const result = await getAcademicDocumentDownloadUrlAction(item.id);
                          if (result.ok && result.url) {
                            window.open(result.url, "_blank", "noopener,noreferrer");
                          }
                        });
                      }}
                    />
                    {data.canArchive && item.status === "ACTIVE" && !isDemo ? (
                      <AcademicIconAction
                        label={`Archive ${item.title}`}
                        icon="archive"
                        disabled={pending}
                        data-action="ARCHIVE"
                        data-record-id={item.id}
                        onClick={() => setArchiveId(item.id)}
                      />
                    ) : null}
                  </AcademicIconActions>
                </td>
              </>
            );
          }}
        />
      ) : null}

      {uploadOpen ? (
        <AcademicsLargeModal
          title="Upload Document"
          subtitle={`Max ${ACADEMIC_DOCUMENTS_MAX_FILE_SIZE_MB} MB · PDF / JPEG / PNG`}
          onClose={() => {
            setUploadOpen(false);
            setUploadMessage(null);
          }}
        >
          <form data-issm-confirm="save"
            className="space-y-2 text-[13px]"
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
                  setUploadOpen(false);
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
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setUploadOpen(false)}>
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={
                  pending ||
                  (selfUpload && !selfOwner) ||
                  (!selfUpload && (!selectedOwner || ownerOptions.length === 0))
                }
               loading={pending} loadingLabel="Uploading…">
                Upload document
              </Button>
            </div>
          </form>
        </AcademicsLargeModal>
      ) : null}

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
              {demoPreview || isLocalDemoRecordId(viewItem.id) ? (
                <p className="text-[12px] text-[var(--issm-muted)]">
                  Demo preview — metadata only. Download is disabled.
                </p>
              ) : (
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
              )}
            </>
          }
        >
          <dl className="grid gap-3 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-[var(--issm-muted)]">File</dt>
              <dd>{viewItem.fileName}</dd>
            </div>
            <div>
              <dt className="text-[var(--issm-muted)]">Type</dt>
              <dd>{fileTypeLabel(viewItem.mimeType, viewItem.fileName)}</dd>
            </div>
            <div>
              <dt className="text-[var(--issm-muted)]">Owner</dt>
              <dd>{viewItem.ownerType}</dd>
            </div>
            <div>
              <dt className="text-[var(--issm-muted)]">Uploaded</dt>
              <dd>{formatUploadedAt(viewItem.createdAt)}</dd>
            </div>
            <div>
              <dt className="text-[var(--issm-muted)]">Status</dt>
              <dd>{ACADEMIC_DOCUMENT_STATUS_LABELS[viewItem.status]}</dd>
            </div>
            {viewItem.description ? (
              <div className="sm:col-span-2">
                <dt className="text-[var(--issm-muted)]">Description</dt>
                <dd>{viewItem.description}</dd>
              </div>
            ) : null}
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
                pageCacheRef.current.clear();
                router.refresh();
              } else {
                toast.error(
                  academicFeedbackMessage(result.message, "Unable to remove document. Please try again."),
                );
              }
            });
          }}
        />
      ) : null}

      {!data.embedded ? (
        <p className="text-[12px] text-[var(--issm-muted)]">
          Files stay in the private Academic Documents bucket.{" "}
          <Link href="." className="underline-offset-2 hover:underline">
            Refresh list
          </Link>
        </p>
      ) : null}
    </div>
  );
}
