"use client";
import { formatDisplayDateTime } from "@/lib/datetime/display-format";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  AcademicIconAction,
  AcademicIconActions,
} from "@/components/academic/academic-icon-action";
import { ReviewSubmissionModal } from "@/components/academic-document-compliance/review-submission-modal";
import { TableHeaderFilter } from "@/components/data-table";
import { IssmDataTable } from "@/components/datatable/issm-data-table";
import type { IssmDataTableColumn, IssmDataTableSortState } from "@/lib/datatable/initialize-datatable";
import {
  SoftDeskPageCache,
  buildSoftDeskPageKey,
  softReplaceUrl,
} from "@/lib/academics/soft-desk-page-cache";
import {
  complianceQueueHref,
  type ComplianceQueueQuery,
} from "@/lib/academic/document-compliance-query";
import type { ComplianceHubPageData } from "@/server/services/academic-document-compliance/workspace";
import {
  ACADEMIC_COMPLIANCE_SUBMISSION_STATUS_LABELS,
  ACADEMIC_COMPLIANCE_SUBMISSION_STATUSES,
  type AcademicComplianceQueueRow,
} from "@/types/academic-document-compliance";

export function VerificationQueueWorkspace({
  data,
  deskAuthKey = "session",
}: {
  data: Pick<ComplianceHubPageData, "listBasePath" | "queue" | "loadError" | "persistence">;
  deskAuthKey?: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const query = data.queue.query;
  const [liveRows, setLiveRows] = useState(data.queue.items);
  const [liveTotal, setLiveTotal] = useState(data.queue.total);
  const [liveQuery, setLiveQuery] = useState(query);
  const [jsonPending, setJsonPending] = useState(false);
  const [reviewRow, setReviewRow] = useState<AcademicComplianceQueueRow | null>(null);
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pageCacheRef = useRef(
    new SoftDeskPageCache<AcademicComplianceQueueRow>({ ttlMs: 120_000, maxEntries: 32 }),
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
    items: data.queue.items,
    total: data.queue.total,
    query,
  });
  if (
    data.queue.items !== serverSnap.items ||
    data.queue.total !== serverSnap.total ||
    query !== serverSnap.query
  ) {
    setServerSnap({ items: data.queue.items, total: data.queue.total, query });
    setLiveRows(data.queue.items);
    setLiveTotal(data.queue.total);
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
      { authKey: deskAuthKey, resource: "academics-docs-queue" },
      {
        page: q.page,
        pageSize: q.pageSize,
        q: q.q,
        status: q.status,
        campusId: q.campusId,
        sectionId: q.sectionId,
      },
    );
    cache.set(key, {
      rows: serverSnap.items,
      total: serverSnap.total,
      totalExact: true,
    });
  }, [deskAuthKey, serverSnap]);

  const role = data.listBasePath.includes("/coordinator")
    ? ("FACULTY_COORDINATOR" as const)
    : ("ACADEMIC_ADMIN" as const);

  function cacheAuth() {
    return { authKey: deskAuthKey, resource: "academics-docs-queue" };
  }

  function hrefFor(patch: Partial<ComplianceQueueQuery>) {
    return complianceQueueHref(data.listBasePath, liveQuery, patch);
  }

  async function fetchQueuePage(next: ComplianceQueueQuery, signal?: AbortSignal) {
    const res = await fetch("/api/academics/documents/queue/page", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ role, ...next }),
      signal,
      cache: "no-store",
    });
    const json = (await res.json()) as {
      ok?: boolean;
      message?: string;
      rows?: AcademicComplianceQueueRow[];
      total?: number;
    };
    if (!res.ok || json.ok === false) {
      throw new Error(json.message || "Verification queue could not be loaded.");
    }
    return { rows: json.rows ?? [], total: Number(json.total ?? 0), totalExact: true as const };
  }

  async function loadQueueJson(patch: Partial<ComplianceQueueQuery>) {
    const next: ComplianceQueueQuery = { ...liveQuery, ...patch };
    softReplaceUrl(complianceQueueHref(data.listBasePath, liveQuery, patch));

    const key = buildSoftDeskPageKey(cacheAuth(), {
      page: next.page,
      pageSize: next.pageSize,
      q: next.q,
      status: next.status,
      campusId: next.campusId,
      sectionId: next.sectionId,
    });
    const cached = pageCacheRef.current.get(key);
    if (cached) {
      setLiveRows(cached.rows);
      setLiveTotal(cached.total);
      setLiveQuery(next);
      void pageCacheRef.current.load(
        buildSoftDeskPageKey(cacheAuth(), { ...next, page: next.page + 1 }),
        async () => fetchQueuePage({ ...next, page: next.page + 1 }),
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
        fetchQueuePage(next, abort.signal),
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

  const columns = useMemo<IssmDataTableColumn<AcademicComplianceQueueRow>[]>(
    () => [
      {
        key: "student",
        label: "Student",
        getValue: (row) => `${row.studentName} ${row.registerNumber ?? ""}`,
      },
      { key: "requirement", label: "Requirement", getValue: (row) => row.requirementTitle },
      {
        key: "status",
        label: "Status",
        getValue: (row) => ACADEMIC_COMPLIANCE_SUBMISSION_STATUS_LABELS[row.status],
      },
      {
        key: "version",
        label: "Version",
        getValue: (row) => String(row.version),
      },
      {
        key: "uploaded",
        label: "Uploaded",
        getValue: (row) => formatDisplayDateTime(row.uploadedAt, { timeZone: "UTC" }),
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
        void loadQueueJson({ q: next.search, page: 1, pageSize: next.pageSize });
      }, 300);
      return;
    }
    void loadQueueJson({
      page: next.page,
      pageSize: next.pageSize,
      q: next.search,
    });
  }

  const statusFilterOptions = useMemo(
    () =>
      ACADEMIC_COMPLIANCE_SUBMISSION_STATUSES.map((value) => ({
        value,
        label: ACADEMIC_COMPLIANCE_SUBMISSION_STATUS_LABELS[value],
      })),
    [],
  );

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-[16px] font-semibold text-[var(--issm-ink)]">Verification queue</h2>
        <p className="text-[13px] text-[var(--issm-muted)]">
          Review uploaded student submissions in your authorized scope.
        </p>
      </div>

      {data.loadError ? (
        <div className="rounded-md border border-destructive/30 bg-white px-3 py-3">
          <p className="text-[13px] font-semibold text-destructive">Unable to load queue</p>
          <p className="mt-1 text-[13px] text-muted-foreground">{data.loadError}</p>
        </div>
      ) : (
        <IssmDataTable
          tableId="academic-compliance-verification-queue"
          className="lead-desk-datatable"
          mode="server"
          columnSort={false}
          preserveDataOnLoading
          rows={liveRows}
          columns={columns}
          getRowKey={(row) => row.submissionId}
          serverTotal={liveTotal}
          serverPage={liveQuery.page}
          serverPageSize={liveQuery.pageSize}
          serverSearch={liveQuery.q}
          onServerQueryChange={onServerQueryChange}
          loading={jsonPending || pending}
          hasActiveSearch={Boolean(liveQuery.q.trim())}
          searchPlaceholder="Student or requirement"
          emptyMessage="No submissions awaiting review in your scope."
          noMatchMessage="No submissions match this search or filter."
          tableClassName="min-w-[860px]"
          toolbarEnd={
            <TableHeaderFilter
              label="Status"
              value={liveQuery.status}
              options={statusFilterOptions}
              onChange={(value) => {
                void loadQueueJson({
                  status: value as ComplianceQueueQuery["status"],
                  page: 1,
                });
              }}
            />
          }
          renderRow={(row) => (
            <>
              <td>
                {row.studentName}
                {row.registerNumber ? (
                  <span className="block text-[12px] text-[var(--issm-muted)]">
                    {row.registerNumber}
                  </span>
                ) : null}
              </td>
              <td>{row.requirementTitle}</td>
              <td>{ACADEMIC_COMPLIANCE_SUBMISSION_STATUS_LABELS[row.status]}</td>
              <td>{row.version}</td>
              <td>
                {formatDisplayDateTime(row.uploadedAt, { timeZone: "UTC" })} UTC
              </td>
              <td className="academic-col-actions text-right">
                <AcademicIconActions>
                  <AcademicIconAction
                    label={`Review ${row.requirementTitle}`}
                    icon="view"
                    onClick={() => setReviewRow(row)}
                  />
                </AcademicIconActions>
              </td>
            </>
          )}
        />
      )}

      {reviewRow ? (
        <ReviewSubmissionModal
          key={reviewRow.submissionId}
          row={reviewRow}
          onClose={() => setReviewRow(null)}
        />
      ) : null}
    </div>
  );
}