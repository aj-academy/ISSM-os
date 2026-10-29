"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  AcademicIconAction,
  AcademicIconActions,
} from "@/components/academic/academic-icon-action";
import { ReviewSubmissionModal } from "@/components/academic-document-compliance/review-submission-modal";
import {
  DataTablePagination,
  DataTableSearch,
  DataTableShell,
  TableHeaderFilter,
} from "@/components/data-table";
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
}: {
  data: Pick<ComplianceHubPageData, "listBasePath" | "queue" | "loadError" | "persistence">;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const query = data.queue.query;
  const pageCount = Math.max(1, Math.ceil(data.queue.total / query.pageSize));
  const [reviewRow, setReviewRow] = useState<AcademicComplianceQueueRow | null>(null);

  function hrefFor(patch: Partial<ComplianceQueueQuery>) {
    return complianceQueueHref(data.listBasePath, query, patch);
  }

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-[16px] font-semibold text-[var(--issm-ink)]">Verification queue</h2>
        <p className="text-[13px] text-[var(--issm-muted)]">
          Review uploaded student submissions in your authorized scope.
        </p>
      </div>

      <DataTableShell
        hasError={Boolean(data.loadError)}
        isEmpty={!data.loadError && data.queue.items.length === 0}
        error={
          data.loadError ? (
            <div className="rounded-md border border-destructive/30 bg-white px-3 py-3">
              <p className="text-[13px] font-semibold text-destructive">Unable to load queue</p>
              <p className="mt-1 text-[13px] text-muted-foreground">{data.loadError}</p>
            </div>
          ) : null
        }
        empty={
          <p className="py-6 text-[13px] text-muted-foreground" data-empty-state="queue">
            No submissions awaiting review in your scope.
          </p>
        }
        toolbar={
          <DataTableSearch
            key={query.q}
            value={query.q}
            label="Search queue"
            placeholder="Student or requirement"
            loading={pending}
            className="max-w-md"
            onChange={(next) => {
              startTransition(() => {
                router.push(hrefFor({ q: next, page: 1 }));
              });
            }}
          />
        }
        footer={
          <DataTablePagination
            page={query.page}
            totalPages={pageCount}
            total={data.queue.total}
            pageSize={query.pageSize}
            pending={pending}
            getPageHref={(nextPage) => hrefFor({ page: nextPage })}
            getPageSizeHref={(size) => hrefFor({ page: 1, pageSize: size })}
          />
        }
      >
        <div className="academic-table-wrap issm-table-scroll rounded-md border border-[var(--issm-line)] bg-white">
          <table className="academic-table w-full min-w-[860px] text-left text-[13px]">
            <thead>
              <tr className="border-b border-[var(--issm-line)] bg-white">
                <th className="px-3 py-2 font-semibold">Student</th>
                <th className="px-3 py-2 font-semibold">Requirement</th>
                <th className="px-3 py-2 font-semibold">
                  <TableHeaderFilter
                    label="Status"
                    value={query.status}
                    options={ACADEMIC_COMPLIANCE_SUBMISSION_STATUSES.map((value) => ({
                      value,
                      label: ACADEMIC_COMPLIANCE_SUBMISSION_STATUS_LABELS[value],
                    }))}
                    onChange={(value) =>
                      router.push(
                        hrefFor({
                          status: value as ComplianceQueueQuery["status"],
                          page: 1,
                        }),
                      )
                    }
                  />
                </th>
                <th className="px-3 py-2 font-semibold">Version</th>
                <th className="px-3 py-2 font-semibold">Uploaded</th>
                <th className="px-3 py-2 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {data.queue.items.map((row) => (
                <tr key={row.submissionId} className="border-b border-[var(--issm-line)]">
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
                    {ACADEMIC_COMPLIANCE_SUBMISSION_STATUS_LABELS[row.status]}
                  </td>
                  <td className="px-3 py-2">{row.version}</td>
                  <td className="px-3 py-2">
                    {new Date(row.uploadedAt).toLocaleString("en-GB", {
                      timeZone: "UTC",
                      year: "numeric",
                      month: "2-digit",
                      day: "2-digit",
                      hour: "2-digit",
                      minute: "2-digit",
                      second: "2-digit",
                      hour12: false,
                    })}{" "}
                    UTC
                  </td>
                  <td className="px-3 py-2 text-right">
                    <AcademicIconActions>
                      <AcademicIconAction
                        label={`Review ${row.requirementTitle}`}
                        icon="view"
                        onClick={() => setReviewRow(row)}
                      />
                    </AcademicIconActions>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </DataTableShell>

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
