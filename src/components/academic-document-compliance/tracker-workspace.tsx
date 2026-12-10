"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  AcademicIconAction,
  AcademicIconActions,
} from "@/components/academic/academic-icon-action";
import { AcademicsLargeModal } from "@/components/academic/academic-dialog";
import { VersionHistory } from "@/components/academic-document-compliance/version-history";
import { TableHeaderFilter } from "@/components/data-table";
import { IssmDataTable } from "@/components/datatable/issm-data-table";
import type { IssmDataTableColumn, IssmDataTableSortState } from "@/lib/datatable/initialize-datatable";
import {
  SoftDeskPageCache,
  buildSoftDeskPageKey,
  softReplaceUrl,
} from "@/lib/academics/soft-desk-page-cache";
import {
  complianceTrackerHref,
  type ComplianceTrackerQuery,
} from "@/lib/academic/document-compliance-query";
import {
  getAcademicDocumentSubmissionDownloadUrlAction,
  listAcademicDocumentVersionHistoryAction,
} from "@/server/actions/academic-document-compliance";
import type { ComplianceHubPageData } from "@/server/services/academic-document-compliance/workspace";
import {
  ACADEMIC_COMPLIANCE_REQUIREMENT_LEVEL_LABELS,
  ACADEMIC_COMPLIANCE_SUBMISSION_STATUS_LABELS,
  ACADEMIC_COMPLIANCE_SUBMISSION_STATUSES,
  type AcademicComplianceTrackerRow,
  type AcademicDocumentReviewEvent,
  type AcademicDocumentSubmission,
} from "@/types/academic-document-compliance";

function statusLabel(status: AcademicComplianceTrackerRow["status"]) {
  if (status === "MISSING") return "Missing";
  return ACADEMIC_COMPLIANCE_SUBMISSION_STATUS_LABELS[status];
}

export function TrackerWorkspace({
  data,
  deskAuthKey = "session",
}: {
  data: Pick<
    ComplianceHubPageData,
    "listBasePath" | "tracker" | "loadError" | "persistence"
  >;
  deskAuthKey?: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const query = data.tracker.query;
  const [liveRows, setLiveRows] = useState(data.tracker.items);
  const [liveTotal, setLiveTotal] = useState(data.tracker.total);
  const [liveQuery, setLiveQuery] = useState(query);
  const [jsonPending, setJsonPending] = useState(false);
  const [detail, setDetail] = useState<AcademicComplianceTrackerRow | null>(null);
  const [versions, setVersions] = useState<AcademicDocumentSubmission[]>([]);
  const [events, setEvents] = useState<AcademicDocumentReviewEvent[]>([]);
  const [historyPending, setHistoryPending] = useState(false);
  const historyRequest = useRef(0);
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pageCacheRef = useRef(
    new SoftDeskPageCache<AcademicComplianceTrackerRow>({ ttlMs: 120_000, maxEntries: 32 }),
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
    items: data.tracker.items,
    total: data.tracker.total,
    query,
  });
  if (
    data.tracker.items !== serverSnap.items ||
    data.tracker.total !== serverSnap.total ||
    query !== serverSnap.query
  ) {
    setServerSnap({ items: data.tracker.items, total: data.tracker.total, query });
    setLiveRows(data.tracker.items);
    setLiveTotal(data.tracker.total);
    setLiveQuery(query);
  }
  useEffect(() => {
    const cache = pageCacheRef.current;
    cache.bindAuthKey(deskAuthKey);
    if (hydratedSnapRef.current !== null && hydratedSnapRef.current !== serverSnap) {
      cache.clear();
    }
    hydratedSnapRef.current = serverSnap;
    const key = buildSoftDeskPageKey(
      { authKey: deskAuthKey, resource: "academics-docs-tracker" },
      {
        page: serverSnap.query.page,
        pageSize: serverSnap.query.pageSize,
        q: serverSnap.query.q,
        status: serverSnap.query.status,
        requirementId: serverSnap.query.requirementId,
        overdue: serverSnap.query.overdue,
      },
    );
    cache.set(key, {
      rows: serverSnap.items,
      total: serverSnap.total,
      totalExact: true,
    });
  }, [deskAuthKey, serverSnap]);

  const role =
    data.listBasePath.includes("/coordinator")
      ? "FACULTY_COORDINATOR"
      : "ACADEMIC_ADMIN";

  function hrefFor(patch: Partial<ComplianceTrackerQuery>) {
    return complianceTrackerHref(data.listBasePath, liveQuery, patch);
  }

  async function loadTrackerJson(patch: Partial<ComplianceTrackerQuery>) {
    const next: ComplianceTrackerQuery = { ...liveQuery, ...patch };
    softReplaceUrl(complianceTrackerHref(data.listBasePath, liveQuery, patch));

    const key = buildSoftDeskPageKey(
      { authKey: deskAuthKey, resource: "academics-docs-tracker" },
      {
        page: next.page,
        pageSize: next.pageSize,
        q: next.q,
        status: next.status,
        requirementId: next.requirementId,
        overdue: next.overdue,
      },
    );
    const cached = pageCacheRef.current.get(key);
    if (cached) {
      setLiveRows(cached.rows);
      setLiveTotal(cached.total);
      setLiveQuery(next);
      void pageCacheRef.current.load(
        buildSoftDeskPageKey(
          { authKey: deskAuthKey, resource: "academics-docs-tracker" },
          { ...next, page: next.page + 1 },
        ),
        async () => {
          const res = await fetch("/api/academics/documents/tracker/page", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ role, ...next, page: next.page + 1 }),
            cache: "no-store",
          });
          const json = (await res.json()) as {
            ok?: boolean;
            rows?: AcademicComplianceTrackerRow[];
            total?: number;
          };
          if (!res.ok || json.ok === false) return null;
          return { rows: json.rows ?? [], total: Number(json.total ?? 0), totalExact: true };
        },
      );
      return;
    }

    abortRef.current?.abort();
    const abort = new AbortController();
    abortRef.current = abort;
    const gen = ++fetchGenRef.current;
    setJsonPending(true);
    try {
      const entry = await pageCacheRef.current.load(key, async () => {
        const res = await fetch("/api/academics/documents/tracker/page", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ role, ...next }),
          signal: abort.signal,
          cache: "no-store",
        });
        const json = (await res.json()) as {
          ok?: boolean;
          message?: string;
          rows?: AcademicComplianceTrackerRow[];
          total?: number;
        };
        if (!res.ok || json.ok === false) {
          throw new Error(json.message || "Tracker could not be loaded.");
        }
        return { rows: json.rows ?? [], total: Number(json.total ?? 0), totalExact: true };
      });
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

  function openDetail(row: AcademicComplianceTrackerRow) {
    const request = ++historyRequest.current;
    setDetail(row);
    setVersions([]);
    setEvents([]);
    if (!row.submissionId) {
      setHistoryPending(false);
      return;
    }
    setHistoryPending(true);
    void listAcademicDocumentVersionHistoryAction({
      submissionId: row.submissionId,
      requirementId: row.requirementId,
      studentProfileId: row.studentProfileId,
    }).then((result) => {
      if (request !== historyRequest.current) return;
      if (result.ok) {
        setVersions(result.versions);
        setEvents(result.events);
      }
      setHistoryPending(false);
    });
  }

  const columns = useMemo<IssmDataTableColumn<AcademicComplianceTrackerRow>[]>(
    () => [
      {
        key: "student",
        label: "Student",
        getValue: (row) => `${row.studentName} ${row.registerNumber ?? ""}`,
      },
      { key: "requirement", label: "Requirement", getValue: (row) => row.requirementTitle },
      {
        key: "level",
        label: "Level",
        getValue: (row) => ACADEMIC_COMPLIANCE_REQUIREMENT_LEVEL_LABELS[row.requirementLevel],
      },
      {
        key: "status",
        label: "Status",
        getValue: (row) => statusLabel(row.status),
      },
      {
        key: "version",
        label: "Version",
        getValue: (row) => (row.version != null ? String(row.version) : ""),
      },
      {
        key: "overdue",
        label: "Overdue",
        getValue: (row) => (row.overdue ? "Overdue" : "On track"),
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
        void loadTrackerJson({ q: next.search, page: 1, pageSize: next.pageSize });
      }, 300);
      return;
    }
    void loadTrackerJson({
      page: next.page,
      pageSize: next.pageSize,
      q: next.search,
    });
  }

  const statusFilterOptions = useMemo(
    () => [
      ...ACADEMIC_COMPLIANCE_SUBMISSION_STATUSES.map((value) => ({
        value,
        label: ACADEMIC_COMPLIANCE_SUBMISSION_STATUS_LABELS[value],
      })),
      { value: "MISSING", label: "Missing" },
    ],
    [],
  );

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-[16px] font-semibold text-[var(--issm-ink)]">Student document tracker</h2>
        <p className="text-[13px] text-[var(--issm-muted)]">
          Fulfillment across current submissions in your authorized scope.
        </p>
      </div>

      {data.loadError ? (
        <div className="rounded-md border border-destructive/30 bg-white px-3 py-3">
          <p className="text-[13px] font-semibold text-destructive">Unable to load tracker</p>
          <p className="mt-1 text-[13px] text-muted-foreground">{data.loadError}</p>
        </div>
      ) : (
        <IssmDataTable
          tableId="academic-compliance-tracker"
          className="lead-desk-datatable"
          mode="server"
          columnSort={false}
          preserveDataOnLoading
          rows={liveRows}
          columns={columns}
          getRowKey={(row) =>
            `${row.requirementId}:${row.studentProfileId}:${row.submissionId ?? "none"}`
          }
          serverTotal={liveTotal}
          serverPage={liveQuery.page}
          serverPageSize={liveQuery.pageSize}
          serverSearch={liveQuery.q}
          onServerQueryChange={onServerQueryChange}
          loading={jsonPending || pending}
          hasActiveSearch={Boolean(liveQuery.q.trim())}
          searchPlaceholder="Student or requirement"
          emptyMessage="No submissions in scope yet."
          noMatchMessage="No submissions match this search or filter."
          tableClassName="min-w-[920px]"
          toolbarEnd={
            <>
              <TableHeaderFilter
                label="Status"
                value={liveQuery.status}
                options={statusFilterOptions}
                onChange={(value) => {
                  void loadTrackerJson({
                    status: value as ComplianceTrackerQuery["status"],
                    page: 1,
                  });
                }}
              />
              <TableHeaderFilter
                label="Overdue"
                value={liveQuery.overdue}
                options={[
                  { value: "1", label: "Overdue only" },
                  { value: "0", label: "Not overdue" },
                ]}
                onChange={(value) => {
                  void loadTrackerJson({
                    overdue: value as ComplianceTrackerQuery["overdue"],
                    page: 1,
                  });
                }}
              />
            </>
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
              <td>{ACADEMIC_COMPLIANCE_REQUIREMENT_LEVEL_LABELS[row.requirementLevel]}</td>
              <td>{statusLabel(row.status)}</td>
              <td>{row.version ?? "—"}</td>
              <td>{row.overdue ? "Overdue" : "On track"}</td>
              <td className="academic-col-actions text-right">
                <AcademicIconActions>
                  <AcademicIconAction
                    label={`View ${row.requirementTitle} for ${row.studentName}`}
                    icon="view"
                    disabled={pending}
                    data-record-id={`${row.requirementId}:${row.studentProfileId}:${row.submissionId ?? ""}`}
                    onClick={() => openDetail(row)}
                  />
                </AcademicIconActions>
              </td>
            </>
          )}
        />
      )}

      {detail ? (
        <AcademicsLargeModal
          title={detail.requirementTitle}
          subtitle={`${detail.studentName} · ${statusLabel(detail.status)}`}
          onClose={() => setDetail(null)}
        >
          <VersionHistory
            versions={versions}
            events={events}
            pending={historyPending}
            onDownload={(submissionId) => {
              startTransition(async () => {
                const result = await getAcademicDocumentSubmissionDownloadUrlAction(submissionId);
                if (result.ok && result.url) {
                  window.open(result.url, "_blank", "noopener,noreferrer");
                }
              });
            }}
          />
        </AcademicsLargeModal>
      ) : null}
    </div>
  );
}