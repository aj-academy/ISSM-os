"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { DataTablePagination, TableHeaderFilter } from "@/components/data-table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  AdmissionsBackButton,
  AdmissionsDataTable,
  AdmissionsEmptyState,
  AdmissionsErrorState,
  AdmissionsPageHeader,
  AdmissionsSectionCard,
  admissionsControlClassName,
} from "@/components/admissions/ui";
import type {
  DuplicateInboxListItem,
} from "@/server/services/admissions/lead-duplicate-inbox";
import { resolveDuplicateSubmissionAction } from "@/server/actions/admissions-leads";
import { formatAdmissionDateTime } from "@/lib/admissions/display-datetime";
import { admissionLeadSourceLabel } from "@/types/admissions";

const BASE = "/admissions/duplicates";

function formatWhen(value: string) {
  return formatAdmissionDateTime(value);
}

export function DuplicateInboxWorkspace({
  rows,
  total,
  page,
  pageSize,
  filters,
  queueCounts,
  loadError,
  configured,
}: {
  rows: DuplicateInboxListItem[];
  total: number;
  page: number;
  pageSize: number;
  filters: {
    search: string;
    status: string;
    duplicateType: string;
    from: string;
    to: string;
  };
  queueCounts: {
    TOTAL: number;
    NEW_TODAY: number;
    VENDOR: number;
    IMPORT: number;
    INTEGRATION: number;
    NEEDS_REVIEW: number;
  };
  loadError?: string;
  configured: boolean;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  function handleMarkReviewed(id: string, identityMismatch?: boolean) {
    setPendingId(id);
    setActionMessage(null);
    startTransition(async () => {
      const res = await resolveDuplicateSubmissionAction({
        id,
        status: "RESOLVED",
        note: identityMismatch
          ? "Reviewed duplicate enquiry (identity difference noted; canonical primary lead preserved)."
          : "Reviewed duplicate enquiry.",
      });
      setPendingId(null);
      setActionMessage(res.message);
      if (res.ok) {
        router.refresh();
      }
    });
  }

  function hrefFor(next: Partial<typeof filters> & { page?: number }) {
    const params = new URLSearchParams();
    const merged = { ...filters, ...next };
    if (merged.search) params.set("search", merged.search);
    if (merged.status && merged.status !== "ALL") params.set("status", merged.status);
    if (merged.duplicateType && merged.duplicateType !== "ALL") {
      params.set("duplicateType", merged.duplicateType);
    }
    if (merged.from) params.set("from", merged.from);
    if (merged.to) params.set("to", merged.to);
    if (next.page && next.page > 1) params.set("page", String(next.page));
    const qs = params.toString();
    return qs ? `${BASE}?${qs}` : BASE;
  }

  return (
    <div className="space-y-4">
      <AdmissionsPageHeader
        title="Duplicate / Existing Lead Submissions"
        description="Vendor, import and integration submissions that matched an existing canonical lead. Primary acquisition is never overwritten."
        actions={<AdmissionsBackButton fallbackHref="/admissions/leads" />}
      />

      {!configured ? (
        <AdmissionsErrorState title="Not configured" description="Connect Supabase to load the Duplicate Inbox." />
      ) : loadError ? (
        <AdmissionsErrorState title="Could not load duplicates" description={loadError} />
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-6">
            {(
              [
                ["Total", queueCounts.TOTAL],
                ["New Today", queueCounts.NEW_TODAY],
                ["Vendor", queueCounts.VENDOR],
                ["Import", queueCounts.IMPORT],
                ["Integration", queueCounts.INTEGRATION],
                ["Needs Review", queueCounts.NEEDS_REVIEW],
              ] as const
            ).map(([label, value]) => (
              <div
                key={label}
                className="rounded-lg border border-[var(--issm-line)] bg-[var(--issm-surface)] px-3 py-3"
              >
                <p className="m-0 text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
                  {label}
                </p>
                <p className="m-0 mt-1 text-2xl font-bold text-[var(--issm-ink)]">{value}</p>
              </div>
            ))}
          </div>

          <AdmissionsSectionCard title="Filters">
            <form
              className="grid gap-3 md:grid-cols-5"
              onSubmit={(event) => {
                event.preventDefault();
                const data = new FormData(event.currentTarget);
                router.push(
                  hrefFor({
                    search: String(data.get("search") ?? ""),
                    status: String(data.get("status") ?? "ALL"),
                    duplicateType: String(data.get("duplicateType") ?? "ALL"),
                    from: String(data.get("from") ?? ""),
                    to: String(data.get("to") ?? ""),
                    page: 1,
                  }),
                );
              }}
            >
              <Input
                name="search"
                defaultValue={filters.search}
                placeholder="Name, mobile, email…"
                className={admissionsControlClassName}
              />
              <select
                name="status"
                defaultValue={filters.status}
                className={admissionsControlClassName}
              >
                <option value="ALL">All statuses</option>
                <option value="AUTO_MATCHED">Auto matched</option>
                <option value="NEEDS_REVIEW">Needs review</option>
                <option value="RESOLVED">Resolved</option>
                <option value="NOT_DUPLICATE">Not duplicate</option>
              </select>
              <select
                name="duplicateType"
                defaultValue={filters.duplicateType}
                className={admissionsControlClassName}
              >
                <option value="ALL">All types</option>
                <option value="IMPORT">Import</option>
                <option value="INTEGRATION">Integration</option>
                <option value="VENDOR">Vendor</option>
                <option value="WITHIN_FILE">Within file</option>
              </select>
              <Input name="from" type="date" defaultValue={filters.from} className={admissionsControlClassName} />
              <Input name="to" type="date" defaultValue={filters.to} className={admissionsControlClassName} />
              <div className="md:col-span-5">
                <Button type="submit" size="sm">
                  Apply filters
                </Button>
              </div>
            </form>
          </AdmissionsSectionCard>

          <AdmissionsSectionCard title="Duplicate Inbox" description={`${total} submission(s)`}>
            {actionMessage ? (
              <div className="mb-3 rounded-md border border-[var(--issm-line)] bg-[var(--issm-bg)] px-3 py-2 text-xs text-[var(--issm-ink)]">
                {actionMessage}
              </div>
            ) : null}
            {rows.length === 0 ? (
              <AdmissionsEmptyState
                title="No duplicate submissions"
                description="When a vendor or import matches an existing lead, it appears here for college review."
              />
            ) : (
              <AdmissionsDataTable stickyHeader>
                <thead>
                  <tr>
                    <th>Incoming</th>
                    <th>Source / Vendor</th>
                    <th>Received</th>
                    <th>Matched Lead</th>
                    <th>Match reason</th>
                    <th>
                      <TableHeaderFilter
                        label="Status"
                        value={filters.status}
                        options={[
                          { value: "AUTO_MATCHED", label: "Auto matched" },
                          { value: "NEEDS_REVIEW", label: "Needs review" },
                          { value: "RESOLVED", label: "Resolved" },
                          { value: "NOT_DUPLICATE", label: "Not duplicate" },
                        ]}
                        onChange={(value) => {
                          router.push(hrefFor({ status: value, page: 1 }));
                        }}
                      />
                    </th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.id}>
                      <td>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[12px] font-semibold text-[var(--issm-ink)]">
                            {[row.incoming_first_name, row.incoming_last_name].filter(Boolean).join(" ") ||
                              "—"}
                          </span>
                          {row.identity_mismatch ? (
                            <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900">
                              {row.match_reason === "AMBIGUOUS_MOBILE_EMAIL_CONFLICT" || row.match_reason === "DUPLICATE_EMAIL"
                                ? "Identity Review: Email Match / Mobile Differs"
                                : "Identity Review: Name Differs"}
                            </span>
                          ) : null}
                        </div>
                        <div className="text-[11px] text-[var(--issm-muted)]">
                          {row.incoming_mobile_masked ?? row.incoming_mobile ?? "—"}
                        </div>
                        <div className="text-[11px] text-[var(--issm-muted)]">
                          {row.incoming_email_masked ?? row.incoming_email ?? "—"}
                        </div>
                        {row.external_submission_id || row.receipt_code ? (
                          <div className="mt-0.5 font-mono text-[10px] text-[var(--issm-muted)]">
                            {[row.receipt_code, row.external_submission_id].filter(Boolean).join(" · ")}
                          </div>
                        ) : null}
                      </td>
                      <td>
                        <div className="text-[12px]">
                          {row.source_code ? admissionLeadSourceLabel(row.source_code) : "—"}
                        </div>
                        <div className="text-[11px] text-[var(--issm-muted)]">
                          {row.vendor_label ?? row.duplicate_type}
                        </div>
                      </td>
                      <td className="whitespace-nowrap text-[11px]">{formatWhen(row.received_at)}</td>
                      <td>
                        {row.existing_lead_id ? (
                          <>
                            <div className="text-[12px] font-semibold">{row.existing_lead_name ?? "Lead"}</div>
                            <div className="font-mono text-[10px] text-[var(--issm-muted)]">
                              {row.existing_lead_number}
                            </div>
                            {row.existing_mobile_masked || row.existing_email_masked ? (
                              <div className="text-[11px] text-[var(--issm-muted)]">
                                {[row.existing_mobile_masked, row.existing_email_masked]
                                  .filter(Boolean)
                                  .join(" · ")}
                              </div>
                            ) : null}
                            <div className="text-[11px] text-[var(--issm-muted)]">
                              {row.existing_primary_source ?? "—"} · {row.existing_owner_name ?? "Unassigned"} ·{" "}
                              {row.existing_status ?? "—"}
                            </div>
                          </>
                        ) : (
                          <span className="text-[11px] text-[var(--issm-amber)]">Needs review</span>
                        )}
                      </td>
                      <td className="max-w-[12rem] text-[11px]">{row.match_reason ?? "—"}</td>
                      <td>
                        <span className="rounded-full bg-[var(--issm-bg)] px-2 py-0.5 text-[10px] font-semibold uppercase text-[var(--issm-ink)]">
                          {row.status.replaceAll("_", " ")}
                        </span>
                      </td>
                      <td>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {row.existing_lead_id ? (
                            <Button asChild size="sm" variant="outline">
                              <Link href={`/admissions/leads/${row.existing_lead_id}`}>Open Existing Lead</Link>
                            </Button>
                          ) : null}
                          {row.status !== "RESOLVED" && row.status !== "NOT_DUPLICATE" ? (
                            <Button
                              type="button"
                              size="sm"
                              variant="secondary"
                              disabled={isPending && pendingId === row.id}
                              onClick={() => handleMarkReviewed(row.id, row.identity_mismatch)}
                            >
                              {isPending && pendingId === row.id ? "Saving…" : "Mark Reviewed"}
                            </Button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </AdmissionsDataTable>
            )}
            <DataTablePagination
              className="mt-4"
              page={page}
              totalPages={totalPages}
              total={total}
              pageSize={pageSize}
              getPageHref={(nextPage) => hrefFor({ page: nextPage })}
              alwaysShow
            />
          </AdmissionsSectionCard>
        </>
      )}
    </div>
  );
}
