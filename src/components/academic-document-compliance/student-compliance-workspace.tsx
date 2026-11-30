"use client";
import { formatDisplayDate } from "@/lib/datetime/display-format";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AcademicIconAction,
  AcademicIconActions,
} from "@/components/academic/academic-icon-action";
import { DocumentsWorkspace } from "@/components/academic-documents/documents-workspace";
import { UploadSubmissionModal } from "@/components/academic-document-compliance/upload-submission-modal";
import {
  DataTablePagination,
  DataTableSearch,
  DataTableShell,
  TableHeaderFilter,
} from "@/components/data-table";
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

export function StudentComplianceWorkspace(data: StudentCompliancePageData) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const query = data.checklist.query;
  const pageCount = Math.max(1, Math.ceil(data.checklist.total / query.pageSize));
  const [uploadItem, setUploadItem] = useState<AcademicComplianceChecklistItem | null>(null);

  function hrefFor(patch: Partial<ComplianceChecklistQuery>) {
    return complianceChecklistHref(data.listBasePath, query, patch);
  }

  const tabs = [
    { id: "checklist" as const, label: "Requests" },
    { id: "repository" as const, label: "Uploaded files" },
  ];

  return (
    <div className="space-y-4">
      <div className="rounded-md border border-[var(--issm-line)] bg-[#f7f8fb] px-3 py-2">
        <h1 className="text-[18px] font-semibold text-[var(--issm-ink)]">Documents</h1>
        <p className="text-[13px] text-[var(--issm-muted)]">
          Submit documents Academic Admin has requested, and review files you have already uploaded.
        </p>
      </div>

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

          <DataTableShell
            hasError={Boolean(data.loadError)}
            isEmpty={!data.loadError && data.checklist.items.length === 0}
            error={
              data.loadError ? (
                <div className="rounded-md border border-destructive/30 bg-white px-3 py-3">
                  <p className="text-[13px] font-semibold text-destructive">
                    Unable to load checklist
                  </p>
                  <p className="mt-1 text-[13px] text-muted-foreground">{data.loadError}</p>
                </div>
              ) : null
            }
            empty={
              <p className="py-6 text-[13px] text-muted-foreground" data-empty-state="checklist">
                No compliance requirements apply to your current enrolment.
              </p>
            }
            toolbar={
              <DataTableSearch
                key={query.q}
                value={query.q}
                label="Search checklist"
                placeholder="Requirement title"
                loading={pending}
                className="max-w-md"
                onChange={(next) => router.push(hrefFor({ q: next, page: 1 }))}
              />
            }
            footer={
              <DataTablePagination
                page={query.page}
                totalPages={pageCount}
                total={data.checklist.total}
                pageSize={query.pageSize}
                pending={pending}
                getPageHref={(nextPage) => hrefFor({ page: nextPage })}
                getPageSizeHref={(size) => hrefFor({ page: 1, pageSize: size })}
              />
            }
          >
            <div className="academic-table-wrap issm-table-scroll rounded-md border border-[var(--issm-line)] bg-white">
              <table className="academic-table w-full min-w-[780px] text-left text-[13px]">
                <thead>
                  <tr className="border-b border-[var(--issm-line)] bg-white">
                    <th className="px-3 py-2 font-semibold">Requirement</th>
                    <th className="px-3 py-2 font-semibold">
                      <TableHeaderFilter
                        label="Level"
                        value={query.level}
                        options={ACADEMIC_COMPLIANCE_REQUIREMENT_LEVELS.map((value) => ({
                          value,
                          label: ACADEMIC_COMPLIANCE_REQUIREMENT_LEVEL_LABELS[value],
                        }))}
                        onChange={(value) =>
                          router.push(
                            hrefFor({
                              level: value as ComplianceChecklistQuery["level"],
                              page: 1,
                            }),
                          )
                        }
                      />
                    </th>
                    <th className="px-3 py-2 font-semibold">
                      <TableHeaderFilter
                        label="Status"
                        value={query.checklistStatus}
                        options={ACADEMIC_COMPLIANCE_CHECKLIST_STATUSES.map((value) => ({
                          value,
                          label: ACADEMIC_COMPLIANCE_CHECKLIST_STATUS_LABELS[value],
                        }))}
                        onChange={(value) =>
                          router.push(
                            hrefFor({
                              checklistStatus: value as ComplianceChecklistQuery["checklistStatus"],
                              page: 1,
                            }),
                          )
                        }
                      />
                    </th>
                    <th className="px-3 py-2 font-semibold">Due</th>
                    <th className="px-3 py-2 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {data.checklist.items.map((item) => (
                    <tr key={item.requirementId} className="border-b border-[var(--issm-line)]">
                      <td className="px-3 py-2">
                        <span className="font-medium">{item.title}</span>
                        <span className="block text-[12px] text-[var(--issm-muted)]">
                          {ACADEMIC_COMPLIANCE_CATEGORY_LABELS[item.category]}
                        </span>
                        {item.reviewReason ? (
                          <span className="mt-1 block text-[12px] text-[var(--issm-muted)]">
                            Note: {item.reviewReason}
                          </span>
                        ) : null}
                      </td>
                      <td className="px-3 py-2">
                        {ACADEMIC_COMPLIANCE_REQUIREMENT_LEVEL_LABELS[item.requirementLevel]}
                      </td>
                      <td className="px-3 py-2">
                        {ACADEMIC_COMPLIANCE_CHECKLIST_STATUS_LABELS[item.checklistStatus]}
                      </td>
                      <td className="px-3 py-2">
                        {item.dueAt ? formatDisplayDate(item.dueAt) : "—"}
                      </td>
                      <td className="px-3 py-2 text-right">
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
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </DataTableShell>
        </div>
      )}

      {uploadItem ? (
        <UploadSubmissionModal item={uploadItem} onClose={() => setUploadItem(null)} />
      ) : null}
    </div>
  );
}
