"use client";
import { formatDisplayDate } from "@/lib/datetime/display-format";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AcademicIconAction,
  AcademicIconActions,
} from "@/components/academic/academic-icon-action";
import { DocumentsWorkspace } from "@/components/academic-documents/documents-workspace";
import { UploadSubmissionModal } from "@/components/academic-document-compliance/upload-submission-modal";
import { TableHeaderFilter } from "@/components/data-table";
import { IssmDataTable } from "@/components/datatable/issm-data-table";
import type { IssmDataTableColumn, IssmDataTableSortState } from "@/lib/datatable/initialize-datatable";
import {
  SoftDeskPageCache,
  buildSoftDeskPageKey,
  softReplaceUrl,
} from "@/lib/academics/soft-desk-page-cache";
import {
  complianceChecklistHref,
  type ComplianceChecklistQuery,
} from "@/lib/academic/document-compliance-query";
import { getAcademicDocumentSubmissionDownloadUrlAction } from "@/server/actions/academic-document-compliance";
import type { StudentCompliancePageData } from "@/server/services/academic-document-compliance/workspace";
import {
  ACADEMIC_COMPLIANCE_CATEGORY_LABELS,
  ACADEMIC_COMPLIANCE_CHECKLIST_STATUS_LABELS,
  ACADEMIC_COMPLIANCE_CHECKLIST_STATUSES,
  ACADEMIC_COMPLIANCE_REQUIREMENT_LEVEL_LABELS,
  ACADEMIC_COMPLIANCE_REQUIREMENT_LEVELS,
  type AcademicComplianceChecklistItem,
} from "@/types/academic-document-compliance";

export function StudentComplianceWorkspace({
  deskAuthKey = "session",
  ...data
}: StudentCompliancePageData & { deskAuthKey?: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const query = data.checklist.query;
  const [liveRows, setLiveRows] = useState(data.checklist.items);
  const [liveTotal, setLiveTotal] = useState(data.checklist.total);
  const [liveQuery, setLiveQuery] = useState(query);
  const [jsonPending, setJsonPending] = useState(false);
  const [uploadItem, setUploadItem] = useState<AcademicComplianceChecklistItem | null>(null);
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pageCacheRef = useRef(
    new SoftDeskPageCache<AcademicComplianceChecklistItem>({ ttlMs: 120_000, maxEntries: 32 }),
  );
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
    items: data.checklist.items,
    total: data.checklist.total,
    query,
  });
  if (
    data.checklist.items !== serverSnap.items ||
    data.checklist.total !== serverSnap.total ||
    query !== serverSnap.query
  ) {
    setServerSnap({ items: data.checklist.items, total: data.checklist.total, query });
    setLiveRows(data.checklist.items);
    setLiveTotal(data.checklist.total);
    setLiveQuery(query);
  }
  useEffect(() => {
    const cache = pageCacheRef.current;
    cache.bindAuthKey(deskAuthKey);
    if (hydratedSnapRef.current !== null && hydratedSnapRef.current !== serverSnap) {
      cache.clear();
    }
    hydratedSnapRef.current = serverSnap;
    const q = serverSnap.query;
    const key = buildSoftDeskPageKey(
      { authKey: deskAuthKey, resource: "academics-docs-checklist" },
      {
        page: q.page,
        pageSize: q.pageSize,
        q: q.q,
        checklistStatus: q.checklistStatus,
        level: q.level,
        tab: q.tab,
      },
    );
    cache.set(key, {
      rows: serverSnap.items,
      total: serverSnap.total,
      totalExact: true,
    });
  }, [deskAuthKey, serverSnap]);

  function cacheAuth() {
    return { authKey: deskAuthKey, resource: "academics-docs-checklist" };
  }

  function hrefFor(patch: Partial<ComplianceChecklistQuery>) {
    return complianceChecklistHref(data.listBasePath, liveQuery, patch);
  }

  async function fetchChecklistPage(next: ComplianceChecklistQuery, signal?: AbortSignal) {
    const res = await fetch("/api/academics/documents/checklist/page", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(next),
      signal,
      cache: "no-store",
    });
    const json = (await res.json()) as {
      ok?: boolean;
      message?: string;
      rows?: AcademicComplianceChecklistItem[];
      total?: number;
    };
    if (!res.ok || json.ok === false) {
      throw new Error(json.message || "Checklist could not be loaded.");
    }
    return { rows: json.rows ?? [], total: Number(json.total ?? 0), totalExact: true as const };
  }

  async function loadChecklistJson(patch: Partial<ComplianceChecklistQuery>) {
    const next: ComplianceChecklistQuery = { ...liveQuery, ...patch };
    softReplaceUrl(complianceChecklistHref(data.listBasePath, liveQuery, patch));

    const key = buildSoftDeskPageKey(cacheAuth(), {
      page: next.page,
      pageSize: next.pageSize,
      q: next.q,
      checklistStatus: next.checklistStatus,
      level: next.level,
      tab: next.tab,
    });
    const cached = pageCacheRef.current.get(key);
    if (cached) {
      setLiveRows(cached.rows);
      setLiveTotal(cached.total);
      setLiveQuery(next);
      void pageCacheRef.current.load(
        buildSoftDeskPageKey(cacheAuth(), {
          page: next.page + 1,
          pageSize: next.pageSize,
          q: next.q,
          checklistStatus: next.checklistStatus,
          level: next.level,
          tab: next.tab,
        }),
        async () => fetchChecklistPage({ ...next, page: next.page + 1 }),
      );
      return;
    }

    abortRef.current?.abort();
    const abort = new AbortController();
    abortRef.current = abort;
    const gen = ++fetchGenRef.current;
    setJsonPending(true);
    try {
      const entry = await pageCacheRef.current.load(key, async () =>
        fetchChecklistPage(next, abort.signal),
      );
      if (gen !== fetchGenRef.current || abort.signal.aborted || !entry) return;
      setLiveRows(entry.rows);
      setLiveTotal(entry.total);
      setLiveQuery(next);
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      if (gen !== fetchGenRef.current) return;
      startTransition(() => router.push(hrefFor(patch)));
    } finally {
      if (gen === fetchGenRef.current) setJsonPending(false);
    }
  }

  const tabs = [
    { id: "checklist" as const, label: "Requests" },
    { id: "repository" as const, label: "Uploaded files" },
  ];

  const columns = useMemo<IssmDataTableColumn<AcademicComplianceChecklistItem>[]>(
    () => [
      {
        key: "requirement",
        label: "Requirement",
        getValue: (item) =>
          `${item.title} ${ACADEMIC_COMPLIANCE_CATEGORY_LABELS[item.category]} ${item.reviewReason ?? ""}`,
      },
      {
        key: "level",
        label: "Level",
        getValue: (item) => ACADEMIC_COMPLIANCE_REQUIREMENT_LEVEL_LABELS[item.requirementLevel],
      },
      {
        key: "status",
        label: "Status",
        getValue: (item) => ACADEMIC_COMPLIANCE_CHECKLIST_STATUS_LABELS[item.checklistStatus],
      },
      {
        key: "due",
        label: "Due",
        getValue: (item) => (item.dueAt ? formatDisplayDate(item.dueAt) : ""),
      },
      { key: "actions", label: "Actions", sortable: false, getValue: () => "" },
    ],
    [],
  );

  useEffect(() => {
    return () => {
      if (searchTimer.current) clearTimeout(searchTimer.current);
    };
  }, []);

  function onServerQueryChange(next: {
    page: number;
    pageSize: number;
    search: string;
    sort: IssmDataTableSortState;
  }) {
    if (searchTimer.current) clearTimeout(searchTimer.current);
    const searchChanged = next.search !== liveQuery.q;
    if (searchChanged) {
      searchTimer.current = setTimeout(() => {
        void loadChecklistJson({ q: next.search, page: 1, pageSize: next.pageSize });
      }, 300);
      return;
    }
    void loadChecklistJson({
      page: next.page,
      pageSize: next.pageSize,
      q: next.search,
    });
  }

  return (
    <div className="space-y-4">
      <p className="m-0 text-[13px] text-[var(--issm-muted)]">
        Submit documents Academic Admin has requested, and review files you have already uploaded.
      </p>

      <nav
        aria-label="Student documents sections"
        className="flex flex-wrap gap-1 border-b border-[var(--issm-line)] pb-1"
      >
        {tabs.map((tab) => {
          const active = data.tab === tab.id;
          return (
            <Link
              key={tab.id}
              href={hrefFor({ tab: tab.id, page: 1 })}
              aria-current={active ? "page" : undefined}
              className={
                active
                  ? "rounded-md bg-secondary px-3 py-1.5 text-sm font-medium text-foreground"
                  : "rounded-md px-3 py-1.5 text-sm text-muted-foreground hover:bg-secondary/50"
              }
            >
              {tab.label}
            </Link>
          );
        })}
      </nav>

      {data.tab === "repository" ? (
        <DocumentsWorkspace {...data.repository} />
      ) : (
        <div className="space-y-4">
          {data.message && !data.loadError ? (
            <div
              role="status"
              className="rounded-md border border-[var(--issm-line)] bg-white px-3 py-3 text-[13px] text-[var(--issm-muted)]"
            >
              {data.message}
            </div>
          ) : null}

          {data.loadError ? (
            <div className="rounded-md border border-destructive/30 bg-white px-3 py-3">
              <p className="text-[13px] font-semibold text-destructive">Unable to load checklist</p>
              <p className="mt-1 text-[13px] text-muted-foreground">{data.loadError}</p>
            </div>
          ) : (
            <IssmDataTable
              tableId="academic-compliance-student-checklist"
              className="lead-desk-datatable"
              mode="server"
              columnSort={false}
              preserveDataOnLoading
              rows={liveRows}
              columns={columns}
              getRowKey={(item) => item.requirementId}
              serverTotal={liveTotal}
              serverPage={liveQuery.page}
              serverPageSize={liveQuery.pageSize}
              serverSearch={liveQuery.q}
              onServerQueryChange={onServerQueryChange}
              loading={jsonPending || pending}
              hasActiveSearch={Boolean(liveQuery.q.trim())}
              searchPlaceholder="Requirement title"
              emptyMessage="No compliance requirements apply to your current enrolment."
              noMatchMessage="No requirements match this search or filter."
              tableClassName="min-w-[780px]"
              toolbarEnd={
                <>
                  <TableHeaderFilter
                    label="Level"
                    value={liveQuery.level}
                    options={ACADEMIC_COMPLIANCE_REQUIREMENT_LEVELS.map((value) => ({
                      value,
                      label: ACADEMIC_COMPLIANCE_REQUIREMENT_LEVEL_LABELS[value],
                    }))}
                    onChange={(value) => {
                      void loadChecklistJson({
                        level: value as ComplianceChecklistQuery["level"],
                        page: 1,
                      });
                    }}
                  />
                  <TableHeaderFilter
                    label="Status"
                    value={liveQuery.checklistStatus}
                    options={ACADEMIC_COMPLIANCE_CHECKLIST_STATUSES.map((value) => ({
                      value,
                      label: ACADEMIC_COMPLIANCE_CHECKLIST_STATUS_LABELS[value],
                    }))}
                    onChange={(value) => {
                      void loadChecklistJson({
                        checklistStatus: value as ComplianceChecklistQuery["checklistStatus"],
                        page: 1,
                      });
                    }}
                  />
                </>
              }
              renderRow={(item) => (
                <>
                  <td>
                    <span className="font-medium">{item.title}</span>
                    <span className="block text-[12px] text-[var(--issm-muted)]">
                      {ACADEMIC_COMPLIANCE_CATEGORY_LABELS[item.category]}
                    </span>
                    {item.description ? (
                      <span className="mt-0.5 block text-[12px] text-[var(--issm-muted)]">
                        {item.description}
                      </span>
                    ) : null}
                    {item.reviewReason ? (
                      <span className="mt-1 block text-[12px] text-[var(--issm-muted)]">
                        Note: {item.reviewReason}
                      </span>
                    ) : null}
                  </td>
                  <td>{ACADEMIC_COMPLIANCE_REQUIREMENT_LEVEL_LABELS[item.requirementLevel]}</td>
                  <td>{ACADEMIC_COMPLIANCE_CHECKLIST_STATUS_LABELS[item.checklistStatus]}</td>
                  <td>{item.dueAt ? formatDisplayDate(item.dueAt) : "—"}</td>
                  <td className="academic-col-actions text-right">
                    <AcademicIconActions>
                      {item.canUpload ? (
                        <AcademicIconAction
                          label={`Upload ${item.title}`}
                          icon="upload"
                          disabled={pending || data.persistence !== "READY"}
                          onClick={() => setUploadItem(item)}
                        />
                      ) : null}
                      {item.submissionId ? (
                        <AcademicIconAction
                          label={`Download ${item.title}`}
                          icon="download"
                          disabled={pending}
                          onClick={() => {
                            startTransition(async () => {
                              const result = await getAcademicDocumentSubmissionDownloadUrlAction(
                                item.submissionId!,
                              );
                              if (result.ok && result.url) {
                                window.open(result.url, "_blank", "noopener,noreferrer");
                              }
                            });
                          }}
                        />
                      ) : null}
                    </AcademicIconActions>
                  </td>
                </>
              )}
            />
          )}
        </div>
      )}

      {uploadItem ? (
        <UploadSubmissionModal item={uploadItem} onClose={() => setUploadItem(null)} />
      ) : null}
    </div>
  );
}
