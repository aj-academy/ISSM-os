"use client";

import { useActionState, useMemo, useState } from "react";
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
import { bulkAssignLeadsAction } from "@/server/actions/admissions-lead-assignment";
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
} from "@/types/admissions";
import {
  AdmissionsDataTable,
  AdmissionsEmptyState,
  AdmissionsFilterBar,
  AdmissionsPageHeader,
  AdmissionsSectionCard,
  AdmissionsStatusBadge,
  toneForLeadStatus,
} from "@/components/admissions/ui";
import {
  AdmissionsLeadWorkspaceDrawer,
  type LeadWorkspaceDeskData,
} from "@/components/admissions/lead-workspace-drawer";

const BASE = "/admissions/leads";

type StaffOption = { id: string; full_name: string; email: string; role_code: string };
type ProgrammeOption = { id: string; code: string; name: string };
type OfferingOption = { id: string; label: string; programme_id?: string };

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
  canManageLeadOps = false,
  configured,
  loadError,
  roleLabel,
  initialMode = "list",
  deskData = null,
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
  canManageLeadOps?: boolean;
  configured: boolean;
  loadError?: string;
  roleLabel: string;
  initialMode?: "list" | "create";
  deskData?: LeadWorkspaceDeskData | null;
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

  const [selectedLeadIds, setSelectedLeadIds] = useState<Set<string>>(new Set());
  const bulkAssignableLeads = useMemo(
    () => leads.filter((lead) => lead.status !== "CONVERTED"),
    [leads],
  );

  function toggleLead(leadId: string) {
    setSelectedLeadIds((prev) => {
      const next = new Set(prev);
      if (next.has(leadId)) next.delete(leadId);
      else next.add(leadId);
      return next;
    });
  }

  function toggleSelectAll() {
    setSelectedLeadIds((prev) =>
      prev.size === bulkAssignableLeads.length
        ? new Set()
        : new Set(bulkAssignableLeads.map((lead) => lead.id)),
    );
  }

  type BulkAssignResult =
    | { ok: true; message: string; assigned: number; skipped: Array<{ leadId: string; reason: string }> }
    | { ok: false; message: string; fieldErrors?: Record<string, string> };

  const [bulkResult, bulkAction, bulkPending] = useActionState(
    async (_prev: BulkAssignResult | null, formData: FormData) => {
      formData.set("leadIds", Array.from(selectedLeadIds).join(","));
      const result = (await bulkAssignLeadsAction(formData)) as BulkAssignResult;
      if (result.ok) {
        setSelectedLeadIds(new Set());
        router.refresh();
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
    { key: "UNASSIGNED", label: "Unassigned" },
    { key: "NEEDS_FOLLOW_UP", label: "Needs Follow-up" },
    { key: "OVERDUE", label: "Overdue" },
    { key: "QUALIFIED", label: "Qualified" },
    { key: "CONVERTED", label: "Converted" },
  ] as const;

  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const creating = mode === "create";

  return (
    <div className="space-y-4">
      <AdmissionsPageHeader
        title="Lead Command Desk"
        description={`Counsellor CRM · ${roleLabel}`}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button asChild size="sm" variant="outline">
              <Link href="/admissions/work">Follow-ups / My Work</Link>
            </Button>
            <Button asChild size="sm" variant="outline">
              <Link href="/admissions/calls">Calls</Link>
            </Button>
            {canManageLeads ? (
              <Button type="button" size="sm" onClick={() => setMode("create")}>
                New lead
              </Button>
            ) : null}
          </div>
        }
      />
      <AdmissionsLeadWorkspaceDrawer data={deskData} onClosePath={hrefFor({})} />
      {canManageLeadOps || creating ? (
        <div className="flex flex-wrap items-center gap-2">
          {canManageLeadOps ? (
            <Button asChild size="sm" variant="outline">
              <Link href="/admissions/imports">Bulk imports</Link>
            </Button>
          ) : null}
          {creating && canManageLeads ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                setMode("list");
                setShowDuplicates(false);
              }}
            >
              Back to list
            </Button>
          ) : null}
        </div>
      ) : null}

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

      <AdmissionsFilterBar>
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
      </AdmissionsFilterBar>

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
              {canManageLeadOps ? (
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
              ) : null}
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
          <AdmissionsSectionCard title="Filters">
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
          </AdmissionsSectionCard>

          {canManageLeadOps && selectedLeadIds.size > 0 ? (
            <AdmissionsSectionCard title={`Bulk assign ${selectedLeadIds.size} lead(s)`}>
              <form action={bulkAction} className="flex flex-wrap items-end gap-3">
                <div className="space-y-1">
                  <label htmlFor="bulkAssigneeUserId" className="text-xs font-semibold uppercase">
                    Assign to counsellor
                  </label>
                  <select
                    id="bulkAssigneeUserId"
                    name="assigneeUserId"
                    className="h-10 rounded border border-[var(--issm-border)] bg-white px-3 text-sm"
                    defaultValue=""
                  >
                    <option value="">— Select counsellor —</option>
                    {staffOptions.map((staff) => (
                      <option key={staff.id} value={staff.id}>
                        {staff.full_name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex items-center gap-2 pb-2">
                  <span className="text-sm text-[var(--issm-muted)]">or</span>
                  <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" name="useEngine" value="true" />
                    Use assignment engine
                  </label>
                </div>
                <Button type="submit" disabled={bulkPending}>
                  {bulkPending ? "Assigning…" : "Bulk assign"}
                </Button>
                <Button type="button" variant="outline" onClick={() => setSelectedLeadIds(new Set())}>
                  Clear selection
                </Button>
              </form>
              {bulkResult && !bulkResult.ok ? (
                <p className="mt-2 text-sm text-red-700" role="alert">
                  {bulkResult.message}
                </p>
              ) : null}
              {bulkResult && bulkResult.ok ? (
                <div className="mt-2 text-sm">
                  <p className="text-[var(--issm-green)]">{bulkResult.message}</p>
                  {bulkResult.skipped.length > 0 ? (
                    <ul className="mt-1 list-disc pl-5 text-xs text-[var(--issm-muted)]">
                      {bulkResult.skipped.map((skip) => (
                        <li key={skip.leadId}>
                          {skip.leadId.slice(0, 8)}: {skip.reason}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              ) : null}
            </AdmissionsSectionCard>
          ) : null}

          <AdmissionsSectionCard
            title="Leads"
            description={`${total} record${total === 1 ? "" : "s"} · page ${page} of ${totalPages}`}
          >
              {leads.length === 0 ? (
                <AdmissionsEmptyState
                  title="No leads match the current filters"
                  description="Adjust filters or create a new lead to get started."
                />
              ) : (
                <AdmissionsDataTable>
                    <thead className="border-b border-[var(--issm-line)] text-[11px] uppercase tracking-wide text-[var(--issm-muted)]">
                      <tr>
                        {canManageLeadOps ? (
                          <th className="px-2 py-2 font-semibold">
                            <input
                              type="checkbox"
                              aria-label="Select all leads"
                              checked={
                                bulkAssignableLeads.length > 0 &&
                                selectedLeadIds.size === bulkAssignableLeads.length
                              }
                              onChange={toggleSelectAll}
                            />
                          </th>
                        ) : null}
                        <th className="px-2 py-2 font-semibold">Lead</th>
                        <th className="hidden px-2 py-2 font-semibold lg:table-cell">Mobile</th>
                        <th className="px-2 py-2 font-semibold">Programme</th>
                        <th className="hidden px-2 py-2 font-semibold md:table-cell">Source</th>
                        <th className="px-2 py-2 font-semibold">Owner</th>
                        <th className="px-2 py-2 font-semibold">Status</th>
                        <th className="px-2 py-2 font-semibold">Next FU</th>
                        <th className="hidden px-2 py-2 font-semibold xl:table-cell">Updated</th>
                        <th className="px-2 py-2 font-semibold">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {leads.map((lead) => (
                        <tr key={lead.id} className="border-b border-[var(--issm-line)]">
                          {canManageLeadOps ? (
                            <td className="px-2 py-2">
                              {lead.status !== "CONVERTED" ? (
                                <input
                                  type="checkbox"
                                  aria-label={`Select lead ${lead.lead_number}`}
                                  checked={selectedLeadIds.has(lead.id)}
                                  onChange={() => toggleLead(lead.id)}
                                />
                              ) : null}
                            </td>
                          ) : null}
                          <td className="px-2 py-2">
                            <button
                              type="button"
                              className="text-left"
                              onClick={() => {
                                const base = hrefFor({});
                                const joiner = base.includes("?") ? "&" : "?";
                                router.push(`${base}${joiner}desk=${lead.id}`);
                              }}
                            >
                              <span className="block font-semibold text-[var(--issm-ink)]">
                                {admissionLeadDisplayName(lead)}
                              </span>
                              <span className="block font-mono text-[10px] text-[var(--issm-muted)]">
                                {lead.lead_number}
                              </span>
                            </button>
                          </td>
                          <td className="hidden px-2 py-2 lg:table-cell">
                            <a
                              href={`tel:${lead.mobile}`}
                              className="text-[var(--issm-navy)] no-underline hover:underline"
                            >
                              {lead.mobile}
                            </a>
                          </td>
                          <td className="px-2 py-2 text-[11px]">
                            {lead.programme_code ?? "—"}
                          </td>
                          <td className="hidden px-2 py-2 text-[11px] md:table-cell">
                            {ADMISSION_LEAD_SOURCE_LABELS[lead.source]}
                          </td>
                          <td className="px-2 py-2 text-[11px]">
                            {lead.assigned_to_name ?? (
                              <span className="text-[var(--issm-amber)]">Unassigned</span>
                            )}
                          </td>
                          <td className="px-2 py-2">
                            <AdmissionsStatusBadge
                              domain="lead"
                              value={lead.status}
                              tone={toneForLeadStatus(lead.status)}
                            />
                          </td>
                          <td className="px-2 py-2 whitespace-nowrap text-[11px]">
                            {formatDateTime(lead.next_follow_up_at)}
                          </td>
                          <td className="hidden px-2 py-2 whitespace-nowrap text-[11px] xl:table-cell">
                            {formatDateTime(lead.updated_at)}
                          </td>
                          <td className="px-2 py-2">
                            <div className="flex flex-wrap gap-1">
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() => {
                                  const base = hrefFor({});
                                  const joiner = base.includes("?") ? "&" : "?";
                                  router.push(`${base}${joiner}desk=${lead.id}`);
                                }}
                              >
                                Desk
                              </Button>
                              <Button asChild size="sm" variant="ghost">
                                <Link
                                  href={`/admissions/leads/${lead.id}#lead-calls`}
                                  title="Log call"
                                >
                                  Call
                                </Link>
                              </Button>
                              <details className="relative">
                                <summary className="cursor-pointer list-none rounded border border-[var(--issm-line)] px-2 py-1 text-[11px] font-semibold text-[var(--issm-navy)]">
                                  More
                                </summary>
                                <div className="absolute right-0 z-20 mt-1 min-w-[9rem] rounded border border-[var(--issm-line)] bg-white p-1 shadow-md">
                                  <Link
                                    href={`/admissions/leads/${lead.id}`}
                                    className="block rounded px-2 py-1.5 text-xs no-underline hover:bg-[var(--issm-bg)]"
                                  >
                                    Full page
                                  </Link>
                                  <Link
                                    href={`/admissions/leads/${lead.id}#lead-followups`}
                                    className="block rounded px-2 py-1.5 text-xs no-underline hover:bg-[var(--issm-bg)]"
                                  >
                                    Follow-up
                                  </Link>
                                  {lead.converted_application_id ? (
                                    <Link
                                      href={`/admissions/applications/${lead.converted_application_id}`}
                                      className="block rounded px-2 py-1.5 text-xs no-underline hover:bg-[var(--issm-bg)]"
                                    >
                                      Application
                                    </Link>
                                  ) : (
                                    <Link
                                      href={`/admissions/leads/${lead.id}#lead-convert`}
                                      className="block rounded px-2 py-1.5 text-xs no-underline hover:bg-[var(--issm-bg)]"
                                    >
                                      Convert
                                    </Link>
                                  )}
                                </div>
                              </details>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                </AdmissionsDataTable>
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
          </AdmissionsSectionCard>
        </>
      )}
    </div>
  );
}
