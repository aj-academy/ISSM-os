"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  createLeadAction,
  type AdmissionsLeadsActionResult,
} from "@/server/actions/admissions-leads";
import {
  ADMISSION_LEAD_SOURCE_LABELS,
  ADMISSION_LEAD_SOURCES,
  ADMISSION_LEAD_STATUS_LABELS,
  ADMISSION_LEAD_STATUSES,
  admissionLeadDisplayName,
  type AdmissionApplicant,
  type AdmissionLead,
  type AdmissionLeadListItem,
  type AdmissionLeadSource,
  type AdmissionLeadStatus,
} from "@/types/admissions";

const BASE = "/admissions/leads";

type StaffOption = { id: string; full_name: string; email: string; role_code: string };
type ProgrammeOption = { id: string; code: string; name: string };
type OfferingOption = { id: string; label: string; programme_id?: string };

function StatusBadge({ status }: { status: AdmissionLeadStatus }) {
  return (
    <span className="rounded border border-[var(--issm-border)] px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
      {ADMISSION_LEAD_STATUS_LABELS[status]}
    </span>
  );
}

function formatDateTime(value: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function AdmissionsLeadsWorkspace({
  leads,
  total,
  page,
  pageSize,
  filters,
  staffOptions,
  programmes,
  openOfferings,
  duplicateLeads,
  duplicateApplicants,
  institutionId,
  canManageLeads,
  configured,
  loadError,
  roleLabel,
  initialMode = "list",
}: {
  leads: AdmissionLeadListItem[];
  total: number;
  page: number;
  pageSize: number;
  filters: {
    search: string;
    status: string;
    source: string;
    assignedToUserId: string;
    programmeId: string;
    followUpDue: string;
    queue: string;
  };
  staffOptions: StaffOption[];
  programmes: ProgrammeOption[];
  openOfferings: OfferingOption[];
  duplicateLeads: Array<
    Pick<
      AdmissionLead,
      | "id"
      | "lead_number"
      | "first_name"
      | "middle_name"
      | "last_name"
      | "email"
      | "mobile"
      | "status"
    >
  >;
  duplicateApplicants: AdmissionApplicant[];
  institutionId: string;
  canManageLeads: boolean;
  configured: boolean;
  loadError?: string;
  roleLabel: string;
  initialMode?: "list" | "create";
}) {
  const router = useRouter();
  const [mode, setMode] = useState<"list" | "create">(initialMode);
  const [showDuplicates, setShowDuplicates] = useState(
    duplicateLeads.length > 0 || duplicateApplicants.length > 0,
  );

  const [createResult, createAction, createPending] = useActionState(
    async (_prev: AdmissionsLeadsActionResult | null, formData: FormData) => {
      const result = await createLeadAction(formData);
      if (result.ok && result.id) {
        router.push(`${BASE}/${result.id}`);
      }
      return result;
    },
    null,
  );

  function hrefFor(next: Partial<typeof filters> & { page?: number; draftMobile?: string; draftEmail?: string }) {
    const params = new URLSearchParams();
    const merged = { ...filters, ...next };
    if (merged.search) params.set("search", merged.search);
    if (merged.status && merged.status !== "ALL") params.set("status", merged.status);
    if (merged.source && merged.source !== "ALL") params.set("source", merged.source);
    if (merged.assignedToUserId) params.set("assignedToUserId", merged.assignedToUserId);
    if (merged.programmeId) params.set("programmeId", merged.programmeId);
    if (merged.followUpDue && merged.followUpDue !== "ALL") {
      params.set("followUpDue", merged.followUpDue);
    }
    if (merged.queue && merged.queue !== "ALL") params.set("queue", merged.queue);
    if (next.draftMobile) params.set("draftMobile", next.draftMobile);
    if (next.draftEmail) params.set("draftEmail", next.draftEmail);
    if (next.page && next.page > 1) params.set("page", String(next.page));
    if (mode === "create" || next.draftMobile || next.draftEmail) params.set("create", "1");
    const qs = params.toString();
    return qs ? `${BASE}?${qs}` : BASE;
  }

  const queues = [
    { key: "ALL", label: "All" },
    { key: "MY", label: "My Leads" },
    { key: "NEEDS_FOLLOW_UP", label: "Needs Follow-up" },
    { key: "OVERDUE", label: "Overdue" },
    { key: "QUALIFIED", label: "Qualified" },
    { key: "CONVERTED", label: "Converted" },
  ] as const;

  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const creating = mode === "create";

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-[var(--issm-muted)]">Lead & enquiry CRM · {roleLabel}</p>
        {canManageLeads ? (
          <Button
            type="button"
            onClick={() => {
              setMode(creating ? "list" : "create");
              setShowDuplicates(false);
            }}
          >
            {creating ? "Back to list" : "New Lead"}
          </Button>
        ) : null}
      </div>

      {!configured ? (
        <Card>
          <CardHeader>
            <CardTitle>Database is not configured</CardTitle>
            <CardDescription>Connect Supabase before managing leads.</CardDescription>
          </CardHeader>
        </Card>
      ) : null}
      {loadError ? (
        <Card>
          <CardHeader>
            <CardTitle>Unable to load leads</CardTitle>
            <CardDescription>{loadError}</CardDescription>
          </CardHeader>
        </Card>
      ) : null}

      <div className="flex flex-wrap gap-2">
        {queues.map((queue) => (
          <Button
            key={queue.key}
            asChild
            size="sm"
            variant={filters.queue === queue.key ? "default" : "outline"}
          >
            <Link href={hrefFor({ queue: queue.key, page: 1 })}>{queue.label}</Link>
          </Button>
        ))}
      </div>

      {creating && canManageLeads ? (
        <Card>
          <CardHeader>
            <CardTitle>Create lead</CardTitle>
            <CardDescription>
              Check for matching leads or applicants before creating a new enquiry record.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <form
              className="flex flex-wrap items-end gap-3"
              onSubmit={(event) => {
                event.preventDefault();
                const formData = new FormData(event.currentTarget);
                const mobile = String(formData.get("draftMobile") ?? "");
                const email = String(formData.get("draftEmail") ?? "");
                setShowDuplicates(true);
                router.push(hrefFor({ draftMobile: mobile, draftEmail: email }));
                setMode("create");
              }}
            >
              <div className="space-y-1">
                <label htmlFor="draftMobile" className="text-xs font-semibold uppercase">
                  Mobile
                </label>
                <Input id="draftMobile" name="draftMobile" placeholder="Search duplicates" />
              </div>
              <div className="space-y-1">
                <label htmlFor="draftEmail" className="text-xs font-semibold uppercase">
                  Email
                </label>
                <Input id="draftEmail" name="draftEmail" type="email" placeholder="Optional" />
              </div>
              <Button type="submit" variant="outline">
                Check duplicates
              </Button>
            </form>

            {showDuplicates && (duplicateLeads.length > 0 || duplicateApplicants.length > 0) ? (
              <div className="space-y-3 rounded border border-[var(--issm-border)] p-3">
                <p className="text-sm font-semibold">Possible matches</p>
                {duplicateLeads.map((lead) => (
                  <div key={lead.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                    <div>
                      Lead {lead.lead_number} · {admissionLeadDisplayName(lead)} · {lead.mobile}
                    </div>
                    <Button asChild size="sm" variant="outline">
                      <Link href={`${BASE}/${lead.id}`}>Open existing lead</Link>
                    </Button>
                  </div>
                ))}
                {duplicateApplicants.map((applicant) => (
                  <div
                    key={applicant.id}
                    className="flex flex-wrap items-center justify-between gap-2 text-sm"
                  >
                    <div>
                      Applicant · {admissionLeadDisplayName(applicant)} · {applicant.mobile}
                    </div>
                    <Button asChild size="sm" variant="outline">
                      <Link href={`/admissions/applicants/${applicant.id}`}>Open applicant</Link>
                    </Button>
                  </div>
                ))}
                <p className="text-xs text-[var(--issm-muted)]">
                  You may continue creating a new lead if this is a legitimate repeat enquiry.
                </p>
              </div>
            ) : null}

            <form action={createAction} className="grid gap-3 md:grid-cols-2">
              <input type="hidden" name="institutionId" value={institutionId} />
              <div className="space-y-1">
                <label htmlFor="firstName" className="text-xs font-semibold uppercase">
                  First name
                </label>
                <Input id="firstName" name="firstName" required />
              </div>
              <div className="space-y-1">
                <label htmlFor="middleName" className="text-xs font-semibold uppercase">
                  Middle name
                </label>
                <Input id="middleName" name="middleName" />
              </div>
              <div className="space-y-1">
                <label htmlFor="lastName" className="text-xs font-semibold uppercase">
                  Last name
                </label>
                <Input id="lastName" name="lastName" required />
              </div>
              <div className="space-y-1">
                <label htmlFor="mobile" className="text-xs font-semibold uppercase">
                  Mobile
                </label>
                <Input id="mobile" name="mobile" required />
              </div>
              <div className="space-y-1">
                <label htmlFor="email" className="text-xs font-semibold uppercase">
                  Email
                </label>
                <Input id="email" name="email" type="email" />
              </div>
              <div className="space-y-1">
                <label htmlFor="alternateMobile" className="text-xs font-semibold uppercase">
                  Alternate mobile
                </label>
                <Input id="alternateMobile" name="alternateMobile" />
              </div>
              <div className="space-y-1">
                <label htmlFor="source" className="text-xs font-semibold uppercase">
                  Source
                </label>
                <select
                  id="source"
                  name="source"
                  required
                  className="h-10 w-full rounded border border-[var(--issm-border)] bg-white px-3 text-sm"
                  defaultValue="OTHER"
                >
                  {ADMISSION_LEAD_SOURCES.map((source) => (
                    <option key={source} value={source}>
                      {ADMISSION_LEAD_SOURCE_LABELS[source]}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label htmlFor="programmeId" className="text-xs font-semibold uppercase">
                  Programme interest
                </label>
                <select
                  id="programmeId"
                  name="programmeId"
                  className="h-10 w-full rounded border border-[var(--issm-border)] bg-white px-3 text-sm"
                  defaultValue=""
                >
                  <option value="">Undecided</option>
                  {programmes.map((programme) => (
                    <option key={programme.id} value={programme.id}>
                      {programme.code} — {programme.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1 md:col-span-2">
                <label
                  htmlFor="admissionProgramOfferingId"
                  className="text-xs font-semibold uppercase"
                >
                  Programme offering (optional)
                </label>
                <select
                  id="admissionProgramOfferingId"
                  name="admissionProgramOfferingId"
                  className="h-10 w-full rounded border border-[var(--issm-border)] bg-white px-3 text-sm"
                  defaultValue=""
                >
                  <option value="">Not selected yet</option>
                  {openOfferings.map((offering) => (
                    <option key={offering.id} value={offering.id}>
                      {offering.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label htmlFor="assignedToUserId" className="text-xs font-semibold uppercase">
                  Assigned staff
                </label>
                <select
                  id="assignedToUserId"
                  name="assignedToUserId"
                  className="h-10 w-full rounded border border-[var(--issm-border)] bg-white px-3 text-sm"
                  defaultValue=""
                >
                  <option value="">Unassigned</option>
                  {staffOptions.map((staff) => (
                    <option key={staff.id} value={staff.id}>
                      {staff.full_name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label htmlFor="nextFollowUpAt" className="text-xs font-semibold uppercase">
                  Next follow-up
                </label>
                <Input id="nextFollowUpAt" name="nextFollowUpAt" type="datetime-local" />
              </div>
              <div className="space-y-1 md:col-span-2">
                <label htmlFor="enquirySummary" className="text-xs font-semibold uppercase">
                  Enquiry summary
                </label>
                <textarea
                  id="enquirySummary"
                  name="enquirySummary"
                  rows={3}
                  className="w-full rounded border border-[var(--issm-border)] bg-white px-3 py-2 text-sm"
                />
              </div>
              {createResult && !createResult.ok ? (
                <p className="md:col-span-2 text-sm text-red-700" role="alert">
                  {createResult.message}
                </p>
              ) : null}
              <div className="md:col-span-2">
                <Button type="submit" disabled={createPending}>
                  {createPending ? "Saving…" : "Create lead"}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : (
        <>
          <Card>
            <CardHeader>
              <CardTitle>Filters</CardTitle>
            </CardHeader>
            <CardContent>
              <form
                className="grid gap-3 md:grid-cols-2 lg:grid-cols-3"
                onSubmit={(event) => {
                  event.preventDefault();
                  const formData = new FormData(event.currentTarget);
                  router.push(
                    hrefFor({
                      search: String(formData.get("search") ?? ""),
                      status: String(formData.get("status") ?? "ALL"),
                      source: String(formData.get("source") ?? "ALL"),
                      assignedToUserId: String(formData.get("assignedToUserId") ?? ""),
                      programmeId: String(formData.get("programmeId") ?? ""),
                      followUpDue: String(formData.get("followUpDue") ?? "ALL"),
                      page: 1,
                    }),
                  );
                }}
              >
                <div className="space-y-1 md:col-span-2 lg:col-span-3">
                  <label htmlFor="search" className="text-xs font-semibold uppercase">
                    Search
                  </label>
                  <Input id="search" name="search" defaultValue={filters.search} />
                </div>
                <div className="space-y-1">
                  <label htmlFor="status" className="text-xs font-semibold uppercase">
                    Status
                  </label>
                  <select
                    id="status"
                    name="status"
                    defaultValue={filters.status}
                    className="h-10 w-full rounded border border-[var(--issm-border)] bg-white px-3 text-sm"
                  >
                    <option value="ALL">All</option>
                    {ADMISSION_LEAD_STATUSES.map((status) => (
                      <option key={status} value={status}>
                        {ADMISSION_LEAD_STATUS_LABELS[status]}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <label htmlFor="source" className="text-xs font-semibold uppercase">
                    Source
                  </label>
                  <select
                    id="source"
                    name="source"
                    defaultValue={filters.source}
                    className="h-10 w-full rounded border border-[var(--issm-border)] bg-white px-3 text-sm"
                  >
                    <option value="ALL">All</option>
                    {(Object.keys(ADMISSION_LEAD_SOURCE_LABELS) as AdmissionLeadSource[]).map(
                      (source) => (
                        <option key={source} value={source}>
                          {ADMISSION_LEAD_SOURCE_LABELS[source]}
                        </option>
                      ),
                    )}
                  </select>
                </div>
                <div className="space-y-1">
                  <label htmlFor="assignedToUserId" className="text-xs font-semibold uppercase">
                    Assigned staff
                  </label>
                  <select
                    id="assignedToUserId"
                    name="assignedToUserId"
                    defaultValue={filters.assignedToUserId}
                    className="h-10 w-full rounded border border-[var(--issm-border)] bg-white px-3 text-sm"
                  >
                    <option value="">All</option>
                    {staffOptions.map((staff) => (
                      <option key={staff.id} value={staff.id}>
                        {staff.full_name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <label htmlFor="programmeId" className="text-xs font-semibold uppercase">
                    Programme
                  </label>
                  <select
                    id="programmeId"
                    name="programmeId"
                    defaultValue={filters.programmeId}
                    className="h-10 w-full rounded border border-[var(--issm-border)] bg-white px-3 text-sm"
                  >
                    <option value="">All</option>
                    {programmes.map((programme) => (
                      <option key={programme.id} value={programme.id}>
                        {programme.code} — {programme.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <label htmlFor="followUpDue" className="text-xs font-semibold uppercase">
                    Follow-up due
                  </label>
                  <select
                    id="followUpDue"
                    name="followUpDue"
                    defaultValue={filters.followUpDue}
                    className="h-10 w-full rounded border border-[var(--issm-border)] bg-white px-3 text-sm"
                  >
                    <option value="ALL">All</option>
                    <option value="OVERDUE">Overdue</option>
                    <option value="TODAY">Today</option>
                    <option value="UPCOMING">Upcoming</option>
                  </select>
                </div>
                <div className="flex items-end gap-2 md:col-span-2 lg:col-span-3">
                  <Button type="submit">Apply filters</Button>
                  <Button asChild type="button" variant="outline">
                    <Link href={BASE}>Reset</Link>
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Leads</CardTitle>
              <CardDescription>
                {total} record{total === 1 ? "" : "s"} · page {page} of {totalPages}
              </CardDescription>
            </CardHeader>
            <CardContent>
              {leads.length === 0 ? (
                <p className="text-sm text-[var(--issm-muted)]">No leads match the current filters.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="min-w-full text-left text-sm">
                    <thead className="border-b border-[var(--issm-border)] text-[11px] uppercase tracking-wide text-[var(--issm-muted)]">
                      <tr>
                        <th className="px-2 py-2 font-semibold">Lead ID</th>
                        <th className="px-2 py-2 font-semibold">Name</th>
                        <th className="px-2 py-2 font-semibold">Mobile</th>
                        <th className="px-2 py-2 font-semibold">Programme</th>
                        <th className="px-2 py-2 font-semibold">Source</th>
                        <th className="px-2 py-2 font-semibold">Owner</th>
                        <th className="px-2 py-2 font-semibold">Status</th>
                        <th className="px-2 py-2 font-semibold">Next follow-up</th>
                        <th className="px-2 py-2 font-semibold">Created</th>
                        <th className="px-2 py-2 font-semibold">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {leads.map((lead) => (
                        <tr key={lead.id} className="border-b border-[var(--issm-border)]">
                          <td className="px-2 py-3 font-mono text-xs">{lead.lead_number}</td>
                          <td className="px-2 py-3 font-semibold">
                            {admissionLeadDisplayName(lead)}
                          </td>
                          <td className="px-2 py-3">{lead.mobile}</td>
                          <td className="px-2 py-3">
                            {lead.programme_code
                              ? `${lead.programme_code} — ${lead.programme_name}`
                              : "—"}
                          </td>
                          <td className="px-2 py-3">
                            {ADMISSION_LEAD_SOURCE_LABELS[lead.source]}
                          </td>
                          <td className="px-2 py-3">{lead.assigned_to_name ?? "—"}</td>
                          <td className="px-2 py-3">
                            <StatusBadge status={lead.status} />
                          </td>
                          <td className="px-2 py-3">{formatDateTime(lead.next_follow_up_at)}</td>
                          <td className="px-2 py-3">{formatDateTime(lead.created_at)}</td>
                          <td className="px-2 py-3">
                            <Button asChild size="sm" variant="outline">
                              <Link href={`${BASE}/${lead.id}`}>Open</Link>
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {totalPages > 1 ? (
                <div className="mt-4 flex gap-2">
                  {page > 1 ? (
                    <Button asChild size="sm" variant="outline">
                      <Link href={hrefFor({ page: page - 1 })}>Previous</Link>
                    </Button>
                  ) : null}
                  {page < totalPages ? (
                    <Button asChild size="sm" variant="outline">
                      <Link href={hrefFor({ page: page + 1 })}>Next</Link>
                    </Button>
                  ) : null}
                </div>
              ) : null}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
