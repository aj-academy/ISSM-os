"use client";

import { useActionState, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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
  AdmissionsErrorState,
  AdmissionsField,
  AdmissionsFilterBar,
  AdmissionsPageHeader,
  AdmissionsSectionCard,
  AdmissionsStatusBadge,
  admissionsControlClassName,
  admissionsTextareaClassName,
  toneForLeadStatus,
} from "@/components/admissions/ui";
import {
  AdmissionsLeadWorkspaceDrawer,
  type LeadWorkspaceDeskData,
} from "@/components/admissions/lead-workspace-drawer";
import { LeadRowMoreMenu } from "@/components/admissions/lead-row-more-menu";

const BASE = "/admissions/leads";

type StaffOption = { id: string; full_name: string; email: string; role_code: string };
type ProgrammeOption = { id: string; code: string; name: string };
type OfferingOption = { id: string; label: string; programme_id?: string };

function formatDateTime(value: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const dd = String(date.getDate()).padStart(2, "0");
  const hh = String(date.getHours()).padStart(2, "0");
  const min = String(date.getMinutes()).padStart(2, "0");
  return `${dd}/${mm}/${yyyy} ${hh}:${min}`;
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
  deskId = "",
  deskLoadFailed = false,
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
  deskId?: string;
  deskLoadFailed?: boolean;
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
          <div className="flex flex-wrap items-center gap-2">
            <Button asChild size="sm" variant="ghost">
              <Link href="/admissions/work">My Work</Link>
            </Button>
            <Button asChild size="sm" variant="outline">
              <Link href="/admissions/calls">Calls</Link>
            </Button>
            {canManageLeadOps ? (
              <Button asChild size="sm" variant="outline">
                <Link href="/admissions/imports">Imports</Link>
              </Button>
            ) : null}
            {canManageLeads ? (
              <Button type="button" size="sm" onClick={() => setMode("create")}>
                New lead
              </Button>
            ) : null}
          </div>
        }
      />
      {deskId && deskLoadFailed ? (
        <AdmissionsErrorState
          title="Lead workspace could not be opened"
          description="The selected lead desk failed to load. Retry, or open the full lead page."
          className="mb-3"
          action={
            <>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  const base = hrefFor({});
                  const joiner = base.includes("?") ? "&" : "?";
                  router.push(`${base}${joiner}desk=${deskId}`);
                  router.refresh();
                }}
              >
                Retry desk
              </Button>
              <Button asChild size="sm" variant="outline">
                <Link href={`/admissions/leads/${deskId}`}>Open full lead</Link>
              </Button>
              <Button asChild size="sm" variant="ghost">
                <Link href={hrefFor({})}>Dismiss</Link>
              </Button>
            </>
          }
        />
      ) : null}
      <AdmissionsLeadWorkspaceDrawer data={deskData} onClosePath={hrefFor({})} />

      {!configured ? (
        <AdmissionsErrorState
          title="Database is not configured"
          description="Connect Supabase before managing leads."
        />
      ) : null}
      {loadError ? (
        <AdmissionsErrorState
          title="Unable to load leads"
          description="Leads could not be loaded. Check your connection and try again."
          onRetry={() => router.refresh()}
          retryLabel="Retry"
        />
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
        <AdmissionsSectionCard
          title="Create lead"
          description="Check for matching leads or applicants before creating a new enquiry record."
          actions={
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
          }
        >
          <div className="space-y-5">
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
              <AdmissionsField id="draftMobile" label="Mobile">
                <Input id="draftMobile" name="draftMobile" placeholder="Search duplicates" />
              </AdmissionsField>
              <AdmissionsField id="draftEmail" label="Email">
                <Input id="draftEmail" name="draftEmail" type="email" placeholder="Optional" />
              </AdmissionsField>
              <Button type="submit" variant="outline" size="sm">
                Check duplicates
              </Button>
            </form>

            {showDuplicates && (duplicateLeads.length > 0 || duplicateApplicants.length > 0) ? (
              <div className="space-y-3 rounded-lg border border-[var(--issm-line)] bg-[var(--issm-bg)]/50 p-3">
                <p className="m-0 text-sm font-semibold text-[var(--issm-ink)]">Possible matches</p>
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
                <p className="m-0 text-xs text-[var(--issm-muted)]">
                  You may continue creating a new lead if this is a legitimate repeat enquiry.
                </p>
              </div>
            ) : null}

            <form action={createAction} className="space-y-5">
              <input type="hidden" name="institutionId" value={institutionId} />

              <fieldset className="m-0 space-y-3 border-0 p-0">
                <legend className="mb-1 text-[11px] font-bold uppercase tracking-wide text-[var(--issm-muted)]">
                  Basic information
                </legend>
                <div className="grid gap-3 md:grid-cols-2">
                  <AdmissionsField id="firstName" label="First name" required>
                    <Input id="firstName" name="firstName" required />
                  </AdmissionsField>
                  <AdmissionsField id="middleName" label="Middle name">
                    <Input id="middleName" name="middleName" />
                  </AdmissionsField>
                  <AdmissionsField id="lastName" label="Last name" required>
                    <Input id="lastName" name="lastName" required />
                  </AdmissionsField>
                </div>
              </fieldset>

              <fieldset className="m-0 space-y-3 border-0 p-0">
                <legend className="mb-1 text-[11px] font-bold uppercase tracking-wide text-[var(--issm-muted)]">
                  Contact
                </legend>
                <div className="grid gap-3 md:grid-cols-2">
                  <AdmissionsField id="mobile" label="Mobile" required>
                    <Input id="mobile" name="mobile" required />
                  </AdmissionsField>
                  <AdmissionsField id="email" label="Email">
                    <Input id="email" name="email" type="email" />
                  </AdmissionsField>
                  <AdmissionsField id="alternateMobile" label="Alternate mobile">
                    <Input id="alternateMobile" name="alternateMobile" />
                  </AdmissionsField>
                </div>
              </fieldset>

              <fieldset className="m-0 space-y-3 border-0 p-0">
                <legend className="mb-1 text-[11px] font-bold uppercase tracking-wide text-[var(--issm-muted)]">
                  Programme interest
                </legend>
                <div className="grid gap-3 md:grid-cols-2">
                  <AdmissionsField id="programmeId" label="Programme interest">
                    <select
                      id="programmeId"
                      name="programmeId"
                      className={admissionsControlClassName}
                      defaultValue=""
                    >
                      <option value="">Undecided</option>
                      {programmes.map((programme) => (
                        <option key={programme.id} value={programme.id}>
                          {programme.code} — {programme.name}
                        </option>
                      ))}
                    </select>
                  </AdmissionsField>
                  <AdmissionsField
                    id="admissionProgramOfferingId"
                    label="Programme offering"
                    help="Optional — select when the intake is known."
                  >
                    <select
                      id="admissionProgramOfferingId"
                      name="admissionProgramOfferingId"
                      className={admissionsControlClassName}
                      defaultValue=""
                    >
                      <option value="">Not selected yet</option>
                      {openOfferings.map((offering) => (
                        <option key={offering.id} value={offering.id}>
                          {offering.label}
                        </option>
                      ))}
                    </select>
                  </AdmissionsField>
                </div>
              </fieldset>

              <fieldset className="m-0 space-y-3 border-0 p-0">
                <legend className="mb-1 text-[11px] font-bold uppercase tracking-wide text-[var(--issm-muted)]">
                  Source &amp; assignment
                </legend>
                <div className="grid gap-3 md:grid-cols-2">
                  <AdmissionsField id="source" label="Source" required>
                    <select
                      id="source"
                      name="source"
                      required
                      className={admissionsControlClassName}
                      defaultValue="OTHER"
                    >
                      {ADMISSION_LEAD_SOURCES.map((source) => (
                        <option key={source} value={source}>
                          {ADMISSION_LEAD_SOURCE_LABELS[source]}
                        </option>
                      ))}
                    </select>
                  </AdmissionsField>
                  {canManageLeadOps ? (
                    <AdmissionsField id="assignedToUserId" label="Assigned staff">
                      <select
                        id="assignedToUserId"
                        name="assignedToUserId"
                        className={admissionsControlClassName}
                        defaultValue=""
                      >
                        <option value="">Unassigned</option>
                        {staffOptions.map((staff) => (
                          <option key={staff.id} value={staff.id}>
                            {staff.full_name}
                          </option>
                        ))}
                      </select>
                    </AdmissionsField>
                  ) : null}
                  <AdmissionsField id="nextFollowUpAt" label="Next follow-up">
                    <Input id="nextFollowUpAt" name="nextFollowUpAt" type="datetime-local" />
                  </AdmissionsField>
                </div>
              </fieldset>

              <fieldset className="m-0 space-y-3 border-0 p-0">
                <legend className="mb-1 text-[11px] font-bold uppercase tracking-wide text-[var(--issm-muted)]">
                  Notes
                </legend>
                <AdmissionsField id="enquirySummary" label="Enquiry summary">
                  <textarea
                    id="enquirySummary"
                    name="enquirySummary"
                    rows={3}
                    className={admissionsTextareaClassName}
                  />
                </AdmissionsField>
              </fieldset>

              {createResult && !createResult.ok ? (
                <AdmissionsErrorState
                  title="Could not create lead"
                  description={createResult.message}
                />
              ) : null}

              <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[var(--issm-line)] pt-3">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setMode("list");
                    setShowDuplicates(false);
                  }}
                >
                  Cancel
                </Button>
                <Button type="submit" size="sm" disabled={createPending}>
                  {createPending ? "Saving…" : "Create lead"}
                </Button>
              </div>
            </form>
          </div>
        </AdmissionsSectionCard>
      ) : (
        <>
          <AdmissionsSectionCard inset>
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
              <AdmissionsField id="search" label="Search" className="md:col-span-2 lg:col-span-3">
                <Input
                  id="search"
                  name="search"
                  defaultValue={filters.search}
                  placeholder="Name, mobile, lead ID…"
                />
              </AdmissionsField>
              <AdmissionsField id="status" label="Status">
                <select
                  id="status"
                  name="status"
                  defaultValue={filters.status}
                  className={admissionsControlClassName}
                >
                  <option value="ALL">All</option>
                  {ADMISSION_LEAD_STATUSES.map((status) => (
                    <option key={status} value={status}>
                      {ADMISSION_LEAD_STATUS_LABELS[status]}
                    </option>
                  ))}
                </select>
              </AdmissionsField>
              <AdmissionsField id="source" label="Source">
                <select
                  id="source"
                  name="source"
                  defaultValue={filters.source}
                  className={admissionsControlClassName}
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
              </AdmissionsField>
              <AdmissionsField id="assignedToUserId" label="Assigned staff">
                <select
                  id="assignedToUserId"
                  name="assignedToUserId"
                  defaultValue={filters.assignedToUserId}
                  className={admissionsControlClassName}
                >
                  <option value="">All</option>
                  {staffOptions.map((staff) => (
                    <option key={staff.id} value={staff.id}>
                      {staff.full_name}
                    </option>
                  ))}
                </select>
              </AdmissionsField>
              <AdmissionsField id="programmeId" label="Programme">
                <select
                  id="programmeId"
                  name="programmeId"
                  defaultValue={filters.programmeId}
                  className={admissionsControlClassName}
                >
                  <option value="">All</option>
                  {programmes.map((programme) => (
                    <option key={programme.id} value={programme.id}>
                      {programme.code} — {programme.name}
                    </option>
                  ))}
                </select>
              </AdmissionsField>
              <AdmissionsField id="followUpDue" label="Follow-up due">
                <select
                  id="followUpDue"
                  name="followUpDue"
                  defaultValue={filters.followUpDue}
                  className={admissionsControlClassName}
                >
                  <option value="ALL">All</option>
                  <option value="OVERDUE">Overdue</option>
                  <option value="TODAY">Today</option>
                  <option value="UPCOMING">Upcoming</option>
                </select>
              </AdmissionsField>
              <div className="flex items-end gap-2 md:col-span-2 lg:col-span-3">
                <Button type="submit" size="sm">
                  Apply filters
                </Button>
                <Button asChild type="button" size="sm" variant="outline">
                  <Link href={BASE}>Reset</Link>
                </Button>
              </div>
            </form>
          </AdmissionsSectionCard>

          {canManageLeadOps && selectedLeadIds.size > 0 ? (
            <AdmissionsSectionCard title={`Bulk assign ${selectedLeadIds.size} lead(s)`}>
              <form action={bulkAction} className="flex flex-wrap items-end gap-3">
                <AdmissionsField id="bulkAssigneeUserId" label="Assign to counsellor">
                  <select
                    id="bulkAssigneeUserId"
                    name="assigneeUserId"
                    className={admissionsControlClassName}
                    defaultValue=""
                  >
                    <option value="">— Select counsellor —</option>
                    {staffOptions.map((staff) => (
                      <option key={staff.id} value={staff.id}>
                        {staff.full_name}
                      </option>
                    ))}
                  </select>
                </AdmissionsField>
                <div className="flex items-center gap-2 pb-2">
                  <span className="text-sm text-[var(--issm-muted)]">or</span>
                  <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" name="useEngine" value="true" />
                    Use assignment engine
                  </label>
                </div>
                <Button type="submit" size="sm" disabled={bulkPending}>
                  {bulkPending ? "Assigning…" : "Bulk assign"}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setSelectedLeadIds(new Set())}
                >
                  Clear selection
                </Button>
              </form>
              {bulkResult && !bulkResult.ok ? (
                <AdmissionsErrorState
                  title="Bulk assign failed"
                  description={bulkResult.message}
                  className="mt-3"
                />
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
                title="No leads match these filters"
                description="Adjust filters or create a new lead to get started."
                action={
                  canManageLeads ? (
                    <Button type="button" size="sm" onClick={() => setMode("create")}>
                      New lead
                    </Button>
                  ) : undefined
                }
              />
            ) : (
              <AdmissionsDataTable stickyHeader>
                <thead>
                  <tr>
                    {canManageLeadOps ? (
                      <th>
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
                    <th>Lead</th>
                    <th className="hidden lg:table-cell">Mobile</th>
                    <th>Programme</th>
                    <th className="hidden md:table-cell">Source</th>
                    <th>Owner</th>
                    <th>Status</th>
                    <th>Next FU</th>
                    <th className="hidden xl:table-cell">Updated</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {leads.map((lead) => {
                    const deskOpen = deskId === lead.id;
                    return (
                      <tr
                        key={lead.id}
                        data-selected={deskOpen ? "true" : undefined}
                      >
                        {canManageLeadOps ? (
                          <td>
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
                        <td>
                          <button
                            type="button"
                            className="text-left"
                            onClick={() => {
                              const base = hrefFor({});
                              const joiner = base.includes("?") ? "&" : "?";
                              router.push(`${base}${joiner}desk=${lead.id}`);
                            }}
                          >
                            <span className="block max-w-[11rem] truncate font-semibold text-[var(--issm-ink)]">
                              {admissionLeadDisplayName(lead)}
                            </span>
                            <span className="block font-mono text-[10px] text-[var(--issm-muted)]">
                              {lead.lead_number}
                            </span>
                          </button>
                        </td>
                        <td className="hidden lg:table-cell">
                          <a
                            href={`tel:${lead.mobile}`}
                            className="text-[var(--issm-navy)] no-underline hover:underline"
                          >
                            {lead.mobile}
                          </a>
                        </td>
                        <td className="max-w-[7rem] truncate text-[11px]">
                          {lead.programme_code ?? "—"}
                        </td>
                        <td className="hidden max-w-[7rem] truncate text-[11px] md:table-cell">
                          {ADMISSION_LEAD_SOURCE_LABELS[lead.source]}
                        </td>
                        <td className="max-w-[8rem] truncate text-[11px]">
                          {lead.assigned_to_name ?? (
                            <span className="text-[var(--issm-amber)]">Unassigned</span>
                          )}
                        </td>
                        <td>
                          <AdmissionsStatusBadge
                            domain="lead"
                            value={lead.status}
                            tone={toneForLeadStatus(lead.status)}
                          />
                        </td>
                        <td className="whitespace-nowrap text-[11px]">
                          {formatDateTime(lead.next_follow_up_at)}
                        </td>
                        <td className="hidden whitespace-nowrap text-[11px] xl:table-cell">
                          {formatDateTime(lead.updated_at)}
                        </td>
                        <td>
                          <div className="flex flex-nowrap items-center gap-1">
                            <Button
                              type="button"
                              size="sm"
                              variant={deskOpen ? "default" : "outline"}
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
                            <LeadRowMoreMenu
                              leadId={lead.id}
                              convertedApplicationId={lead.converted_application_id}
                            />
                          </div>
                        </td>
                      </tr>
                    );
                  })}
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
