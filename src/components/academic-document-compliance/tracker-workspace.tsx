"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  AcademicIconAction,
  AcademicIconActions,
} from "@/components/academic/academic-icon-action";
import { AcademicsLargeModal } from "@/components/academic/academic-dialog";
import { VersionHistory } from "@/components/academic-document-compliance/version-history";
import {
  DataTablePagination,
  DataTableSearch,
  DataTableShell,
  TableHeaderFilter,
} from "@/components/data-table";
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
}: {
  data: Pick<
    ComplianceHubPageData,
    "listBasePath" | "tracker" | "loadError" | "persistence"
  >;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const query = data.tracker.query;
  const pageCount = Math.max(1, Math.ceil(data.tracker.total / query.pageSize));
  const [detail, setDetail] = useState<AcademicComplianceTrackerRow | null>(null);
  const [versions, setVersions] = useState<AcademicDocumentSubmission[]>([]);
  const [events, setEvents] = useState<AcademicDocumentReviewEvent[]>([]);
  const [historyPending, setHistoryPending] = useState(false);
  const historyRequest = useRef(0);

  function hrefFor(patch: Partial<ComplianceTrackerQuery>) {
    return complianceTrackerHref(data.listBasePath, query, patch);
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

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-[16px] font-semibold text-[var(--issm-ink)]">Student document tracker</h2>
        <p className="text-[13px] text-[var(--issm-muted)]">
          Fulfillment across current submissions in your authorized scope.
        </p>
      </div>

      <DataTableShell
        hasError={Boolean(data.loadError)}
        isEmpty={!data.loadError && data.tracker.items.length === 0}
        error={
          data.loadError ? (
            <div className="rounded-md border border-destructive/30 bg-white px-3 py-3">
              <p className="text-[13px] font-semibold text-destructive">Unable to load tracker</p>
              <p className="mt-1 text-[13px] text-muted-foreground">{data.loadError}</p>
            </div>
          ) : null
        }
        empty={
          <p className="py-6 text-[13px] text-muted-foreground" data-empty-state="tracker">
            No submissions in scope yet.
          </p>
        }
        toolbar={
          <DataTableSearch
            key={query.q}
            value={query.q}
            label="Search tracker"
            placeholder="Student or requirement"
            loading={pending}
            className="max-w-md"
            onChange={(next) => router.push(hrefFor({ q: next, page: 1 }))}
          />
        }
        footer={
          <DataTablePagination
            page={query.page}
            totalPages={pageCount}
            total={data.tracker.total}
            pageSize={query.pageSize}
            pending={pending}
            getPageHref={(nextPage) => hrefFor({ page: nextPage })}
            getPageSizeHref={(size) => hrefFor({ page: 1, pageSize: size })}
          />
        }
      >
        <div className="academic-table-wrap issm-table-scroll rounded-md border border-[var(--issm-line)] bg-white">
          <table className="academic-table w-full min-w-[920px] text-left text-[13px]">
            <thead>
              <tr className="border-b border-[var(--issm-line)] bg-white">
                <th className="px-3 py-2 font-semibold">Student</th>
                <th className="px-3 py-2 font-semibold">Requirement</th>
                <th className="px-3 py-2 font-semibold">Level</th>
                <th className="px-3 py-2 font-semibold">
                  <TableHeaderFilter
                    label="Status"
                    value={query.status}
                    options={[
                      ...ACADEMIC_COMPLIANCE_SUBMISSION_STATUSES.map((value) => ({
                        value,
                        label: ACADEMIC_COMPLIANCE_SUBMISSION_STATUS_LABELS[value],
                      })),
                      { value: "MISSING", label: "Missing" },
                    ]}
                    onChange={(value) =>
                      router.push(
                        hrefFor({
                          status: value as ComplianceTrackerQuery["status"],
                          page: 1,
                        }),
                      )
                    }
                  />
                </th>
                <th className="px-3 py-2 font-semibold">Version</th>
                <th className="px-3 py-2 font-semibold">
                  <TableHeaderFilter
                    label="Overdue"
                    value={query.overdue}
                    options={[
                      { value: "1", label: "Overdue only" },
                      { value: "0", label: "Not overdue" },
                    ]}
                    onChange={(value) =>
                      router.push(
                        hrefFor({
                          overdue: value as ComplianceTrackerQuery["overdue"],
                          page: 1,
                        }),
                      )
                    }
                  />
                </th>
                <th className="px-3 py-2 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {data.tracker.items.map((row) => (
                <tr
                  key={`${row.requirementId}:${row.studentProfileId}:${row.submissionId ?? "none"}`}
                  className="border-b border-[var(--issm-line)]"
                >
                  <td className="px-3 py-2">
                    {row.studentName}
                    {row.registerNumber ? (
                      <span className="block text-[12px] text-[var(--issm-muted)]">
                        {row.registerNumber}
                      </span>
                    ) : null}
                  </td>
                  <td className="px-3 py-2">{row.requirementTitle}</td>
                  <td className="px-3 py-2">
                    {ACADEMIC_COMPLIANCE_REQUIREMENT_LEVEL_LABELS[row.requirementLevel]}
                  </td>
                  <td className="px-3 py-2">{statusLabel(row.status)}</td>
                  <td className="px-3 py-2">{row.version ?? "—"}</td>
                  <td className="px-3 py-2">{row.overdue ? "Overdue" : "On track"}</td>
                  <td className="px-3 py-2 text-right">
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
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </DataTableShell>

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
