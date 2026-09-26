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
  AdmissionsPageHeader,
  AdmissionsSectionCard,
  AdmissionsStatusBadge,
  AdmissionsTimeline,
  toneForLeadStatus,
} from "@/components/admissions/ui";
import {
  addLeadFollowupAction,
  assignLeadAction,
  changeLeadStatusAction,
  convertLeadAction,
  type AdmissionsLeadsActionResult,
} from "@/server/actions/admissions-leads";
import {
  reassignLeadAction,
  type AdmissionsLeadAssignmentActionResult,
} from "@/server/actions/admissions-lead-assignment";
import {
  ADMISSION_LEAD_ASSIGNMENT_MODE_LABELS,
  ADMISSION_LEAD_FOLLOWUP_TYPE_LABELS,
  ADMISSION_LEAD_FOLLOWUP_TYPES,
  ADMISSION_LEAD_SOURCE_LABELS,
  ADMISSION_LEAD_STATUS_LABELS,
  ADMISSION_LEAD_TRANSITIONS,
  admissionLeadDisplayName,
  type AdmissionApplicant,
  type AdmissionLeadAssignmentEvent,
  type AdmissionLeadFollowup,
  type AdmissionLeadListItem,
  type AdmissionLeadStatus,
} from "@/types/admissions";

type StaffOption = { id: string; full_name: string; email: string };
type OfferingOption = { id: string; label: string };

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

export function AdmissionsLeadDetail({
  lead,
  followups,
  matchingApplicants,
  staffOptions,
  openOfferings,
  institutionId,
  canManageLeads,
  canManageApplications,
  canManageLeadOps = false,
  assignmentEvents = [],
  roleLabel,
}: {
  lead: AdmissionLeadListItem;
  followups: AdmissionLeadFollowup[];
  matchingApplicants: AdmissionApplicant[];
  staffOptions: StaffOption[];
  openOfferings: OfferingOption[];
  institutionId: string;
  canManageLeads: boolean;
  canManageApplications: boolean;
  canManageLeadOps?: boolean;
  assignmentEvents?: AdmissionLeadAssignmentEvent[];
  roleLabel: string;
}) {
  const router = useRouter();
  const [convertMode, setConvertMode] = useState<"EXISTING" | "NEW">(
    matchingApplicants.length > 0 ? "EXISTING" : "NEW",
  );
  const allowed = ADMISSION_LEAD_TRANSITIONS[lead.status];

  const [statusResult, statusAction, statusPending] = useActionState(
    async (_prev: AdmissionsLeadsActionResult | null, formData: FormData) => {
      const result = await changeLeadStatusAction(formData);
      if (result.ok) router.refresh();
      return result;
    },
    null,
  );

  const [assignResult, assignAction, assignPending] = useActionState(
    async (_prev: AdmissionsLeadsActionResult | null, formData: FormData) => {
      const result = await assignLeadAction(formData);
      if (result.ok) router.refresh();
      return result;
    },
    null,
  );

  const [followupResult, followupAction, followupPending] = useActionState(
    async (_prev: AdmissionsLeadsActionResult | null, formData: FormData) => {
      const result = await addLeadFollowupAction(formData);
      if (result.ok) router.refresh();
      return result;
    },
    null,
  );

  const [convertResult, convertAction, convertPending] = useActionState(
    async (_prev: AdmissionsLeadsActionResult | null, formData: FormData) => {
      const result = await convertLeadAction(formData);
      if (result.ok) {
        if (result.convertedApplicationId) {
          router.push(`/admissions/applications/${result.convertedApplicationId}`);
        } else {
          router.refresh();
        }
      }
      return result;
    },
    null,
  );

  const [reassignResult, reassignAction, reassignPending] = useActionState(
    async (_prev: AdmissionsLeadAssignmentActionResult | null, formData: FormData) => {
      const result = await reassignLeadAction(formData);
      if (result.ok) router.refresh();
      return result;
    },
    null,
  );

  return (
    <div className="space-y-5">
      <AdmissionsPageHeader
        title={admissionLeadDisplayName(lead)}
        description={`${lead.lead_number} · ${ADMISSION_LEAD_SOURCE_LABELS[lead.source]}`}
        meta={
          <div className="flex flex-wrap items-center gap-2">
            <AdmissionsStatusBadge
              label={ADMISSION_LEAD_STATUS_LABELS[lead.status]}
              tone={toneForLeadStatus(lead.status)}
            />
            <span>{roleLabel}</span>
            <span>Assigned: {lead.assigned_to_name ?? "Unassigned"}</span>
          </div>
        }
        actions={
          <Button asChild variant="outline" size="sm">
            <Link href="/admissions/leads">Back to leads</Link>
          </Button>
        }
      />

      <div className="grid gap-4 lg:grid-cols-3">
        <AdmissionsSectionCard title="Overview" className="lg:col-span-2">
          <div className="grid gap-3 text-sm md:grid-cols-2">
            <p>
              <span className="font-semibold">Mobile:</span> {lead.mobile}
            </p>
            <p>
              <span className="font-semibold">Email:</span> {lead.email ?? "—"}
            </p>
            <p>
              <span className="font-semibold">Alternate mobile:</span>{" "}
              {lead.alternate_mobile ?? "—"}
            </p>
            <p>
              <span className="font-semibold">Programme interest:</span>{" "}
              {lead.programme_code
                ? `${lead.programme_code} — ${lead.programme_name}`
                : "Undecided"}
            </p>
            <p>
              <span className="font-semibold">Offering:</span> {lead.offering_label ?? "—"}
            </p>
            <p>
              <span className="font-semibold">Next follow-up:</span>{" "}
              {formatDateTime(lead.next_follow_up_at)}
            </p>
            <p className="md:col-span-2">
              <span className="font-semibold">Enquiry / notes:</span>{" "}
              {lead.enquiry_summary ?? "—"}
            </p>
          </div>
        </AdmissionsSectionCard>

        <AdmissionsSectionCard title="Source / Attribution">
          <dl className="grid gap-2 text-sm">
            <div>
              <dt className="text-[10px] font-semibold uppercase text-[var(--issm-muted)]">
                Source
              </dt>
              <dd className="m-0 font-semibold">{ADMISSION_LEAD_SOURCE_LABELS[lead.source]}</dd>
            </div>
            <div>
              <dt className="text-[10px] font-semibold uppercase text-[var(--issm-muted)]">
                Created
              </dt>
              <dd className="m-0">{formatDateTime(lead.created_at)}</dd>
            </div>
            <div>
              <dt className="text-[10px] font-semibold uppercase text-[var(--issm-muted)]">
                Updated
              </dt>
              <dd className="m-0">{formatDateTime(lead.updated_at)}</dd>
            </div>
          </dl>
        </AdmissionsSectionCard>
      </div>

      <AdmissionsSectionCard
        title="Activity timeline"
        description="Lead follow-up history. Call logging arrives in the CRM Operations phase."
      >
        <AdmissionsTimeline
          items={followups.map((item) => ({
            id: item.id,
            title: `${ADMISSION_LEAD_FOLLOWUP_TYPE_LABELS[item.follow_up_type]} · ${item.summary}`,
            detail: item.outcome ? `Outcome: ${item.outcome}` : undefined,
            meta: `${formatDateTime(item.occurred_at)}${item.created_by_name ? ` · ${item.created_by_name}` : ""}`,
          }))}
          empty="No follow-up activity recorded yet."
        />
        <p className="mt-3 rounded border border-dashed border-[var(--issm-line)] bg-[var(--issm-bg)] px-3 py-2 text-xs text-[var(--issm-muted)]">
          Call Activity — Coming in CRM Operations Phase
        </p>
      </AdmissionsSectionCard>

      <AdmissionsSectionCard
        title="Assignment history"
        description="Lead ownership changes, including bulk imports and the assignment engine."
      >
        <AdmissionsTimeline
          items={assignmentEvents.map((event) => ({
            id: event.id,
            title: `${event.event_type.replaceAll("_", " ")}${
              event.new_owner_name ? ` → ${event.new_owner_name}` : ""
            }`,
            detail: [
              event.previous_owner_name ? `From: ${event.previous_owner_name}` : null,
              event.assignment_mode
                ? `Mode: ${ADMISSION_LEAD_ASSIGNMENT_MODE_LABELS[event.assignment_mode]}`
                : null,
              event.reason,
            ]
              .filter(Boolean)
              .join(" · "),
            meta: `${formatDateTime(event.performed_at)}${
              event.performed_by_name ? ` · ${event.performed_by_name}` : ""
            }`,
          }))}
          empty="No assignment activity recorded yet."
        />
      </AdmissionsSectionCard>

      {canManageLeadOps && lead.status !== "CONVERTED" ? (
        <Card>
          <CardHeader>
            <CardTitle>Reassign lead</CardTitle>
            <CardDescription>
              Reassigning a lead that already has an owner requires a reason for the audit trail.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form action={reassignAction} className="flex flex-wrap items-end gap-3">
              <input type="hidden" name="leadId" value={lead.id} />
              <div className="space-y-1">
                <label htmlFor="newAssigneeUserId" className="text-xs font-semibold uppercase">
                  New assignee
                </label>
                <select
                  id="newAssigneeUserId"
                  name="newAssigneeUserId"
                  required
                  className="h-10 rounded border border-[var(--issm-border)] bg-white px-3 text-sm"
                  defaultValue=""
                >
                  <option value="" disabled>
                    Select counsellor
                  </option>
                  {staffOptions.map((staff) => (
                    <option key={staff.id} value={staff.id}>
                      {staff.full_name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="min-w-[240px] flex-1 space-y-1">
                <label htmlFor="reassignReason" className="text-xs font-semibold uppercase">
                  Reason
                </label>
                <Input id="reassignReason" name="reason" required />
              </div>
              <Button type="submit" disabled={reassignPending}>
                {reassignPending ? "Reassigning…" : "Reassign"}
              </Button>
              {reassignResult && !reassignResult.ok ? (
                <p className="w-full text-sm text-red-700" role="alert">
                  {reassignResult.message}
                </p>
              ) : null}
              {reassignResult && reassignResult.ok ? (
                <p className="w-full text-sm text-[var(--issm-green)]">{reassignResult.message}</p>
              ) : null}
            </form>
          </CardContent>
        </Card>
      ) : null}

      {lead.status === "CONVERTED" ? (
        <AdmissionsSectionCard
          title="Application link"
          description={`Converted ${formatDateTime(lead.converted_at)}`}
        >
          <div className="flex flex-wrap gap-3">
            {lead.converted_applicant_id ? (
              <Button asChild variant="outline">
                <Link href={`/admissions/applicants/${lead.converted_applicant_id}`}>
                  Open applicant
                </Link>
              </Button>
            ) : null}
            {lead.converted_application_id ? (
              <Button asChild>
                <Link href={`/admissions/applications/${lead.converted_application_id}`}>
                  Open application
                </Link>
              </Button>
            ) : null}
          </div>
        </AdmissionsSectionCard>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Follow-ups</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {followups.length === 0 ? (
            <p className="text-sm text-[var(--issm-muted)]">No follow-ups yet.</p>
          ) : (
            <ul className="space-y-3">
              {followups.map((item) => (
                <li
                  key={item.id}
                  className="rounded border border-[var(--issm-border)] px-3 py-2 text-sm"
                >
                  <p className="font-semibold">
                    {formatDateTime(item.occurred_at)} ·{" "}
                    {ADMISSION_LEAD_FOLLOWUP_TYPE_LABELS[item.follow_up_type]}
                  </p>
                  <p>{item.summary}</p>
                  {item.outcome ? (
                    <p className="text-[var(--issm-muted)]">Outcome: {item.outcome}</p>
                  ) : null}
                  {item.next_follow_up_at ? (
                    <p className="text-[var(--issm-muted)]">
                      Next: {formatDateTime(item.next_follow_up_at)}
                    </p>
                  ) : null}
                  {item.created_by_name ? (
                    <p className="text-xs text-[var(--issm-muted)]">By {item.created_by_name}</p>
                  ) : null}
                </li>
              ))}
            </ul>
          )}

          {canManageLeads &&
          !["CONVERTED", "CLOSED", "NOT_INTERESTED"].includes(lead.status) ? (
            <form action={followupAction} className="grid gap-3 rounded border border-[var(--issm-border)] p-3 md:grid-cols-2">
              <input type="hidden" name="institutionId" value={institutionId} />
              <input type="hidden" name="leadId" value={lead.id} />
              <div className="space-y-1">
                <label htmlFor="followUpType" className="text-xs font-semibold uppercase">
                  Type
                </label>
                <select
                  id="followUpType"
                  name="followUpType"
                  required
                  className="h-10 w-full rounded border border-[var(--issm-border)] bg-white px-3 text-sm"
                  defaultValue="CALL"
                >
                  {ADMISSION_LEAD_FOLLOWUP_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {ADMISSION_LEAD_FOLLOWUP_TYPE_LABELS[type]}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label htmlFor="occurredAt" className="text-xs font-semibold uppercase">
                  Occurred at
                </label>
                <Input id="occurredAt" name="occurredAt" type="datetime-local" />
              </div>
              <div className="space-y-1 md:col-span-2">
                <label htmlFor="summary" className="text-xs font-semibold uppercase">
                  Summary
                </label>
                <Input id="summary" name="summary" required />
              </div>
              <div className="space-y-1">
                <label htmlFor="outcome" className="text-xs font-semibold uppercase">
                  Outcome
                </label>
                <Input id="outcome" name="outcome" />
              </div>
              <div className="space-y-1">
                <label htmlFor="nextFollowUpAt" className="text-xs font-semibold uppercase">
                  Next follow-up
                </label>
                <Input id="nextFollowUpAt" name="nextFollowUpAt" type="datetime-local" />
              </div>
              {followupResult && !followupResult.ok ? (
                <p className="md:col-span-2 text-sm text-red-700" role="alert">
                  {followupResult.message}
                </p>
              ) : null}
              <div className="md:col-span-2">
                <Button type="submit" disabled={followupPending}>
                  {followupPending ? "Saving…" : "Add follow-up"}
                </Button>
              </div>
            </form>
          ) : null}
        </CardContent>
      </Card>

      {canManageLeads && lead.status !== "CONVERTED" ? (
        <Card>
          <CardHeader>
            <CardTitle>CRM actions</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {allowed.length > 0 ? (
              <form action={statusAction} className="flex flex-wrap items-end gap-3">
                <input type="hidden" name="institutionId" value={institutionId} />
                <input type="hidden" name="id" value={lead.id} />
                <div className="space-y-1">
                  <label htmlFor="status" className="text-xs font-semibold uppercase">
                    Change status
                  </label>
                  <select
                    id="status"
                    name="status"
                    required
                    className="h-10 rounded border border-[var(--issm-border)] bg-white px-3 text-sm"
                    defaultValue=""
                  >
                    <option value="" disabled>
                      Select status
                    </option>
                    {allowed.map((status) => (
                      <option key={status} value={status}>
                        {ADMISSION_LEAD_STATUS_LABELS[status as AdmissionLeadStatus]}
                      </option>
                    ))}
                  </select>
                </div>
                <Button type="submit" disabled={statusPending}>
                  Update status
                </Button>
                {statusResult && !statusResult.ok ? (
                  <p className="w-full text-sm text-red-700" role="alert">
                    {statusResult.message}
                  </p>
                ) : null}
              </form>
            ) : null}

            <form action={assignAction} className="flex flex-wrap items-end gap-3">
              <input type="hidden" name="institutionId" value={institutionId} />
              <input type="hidden" name="id" value={lead.id} />
              <div className="space-y-1">
                <label htmlFor="assignedToUserId" className="text-xs font-semibold uppercase">
                  Assign staff
                </label>
                <select
                  id="assignedToUserId"
                  name="assignedToUserId"
                  className="h-10 rounded border border-[var(--issm-border)] bg-white px-3 text-sm"
                  defaultValue={lead.assigned_to_user_id ?? ""}
                >
                  <option value="">Unassigned</option>
                  {staffOptions.map((staff) => (
                    <option key={staff.id} value={staff.id}>
                      {staff.full_name}
                    </option>
                  ))}
                </select>
              </div>
              <Button type="submit" variant="outline" disabled={assignPending}>
                Save assignment
              </Button>
              {assignResult && !assignResult.ok ? (
                <p className="w-full text-sm text-red-700" role="alert">
                  {assignResult.message}
                </p>
              ) : null}
            </form>
          </CardContent>
        </Card>
      ) : null}

      {canManageLeads &&
      canManageApplications &&
      ["NEW", "CONTACTED", "FOLLOW_UP", "QUALIFIED"].includes(lead.status) ? (
        <Card>
          <CardHeader>
            <CardTitle>Convert to application</CardTitle>
            <CardDescription>
              Search-first applicant reuse, then create a Phase 3A draft application against an OPEN
              offering.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex gap-2">
              <Button
                type="button"
                size="sm"
                variant={convertMode === "EXISTING" ? "default" : "outline"}
                onClick={() => setConvertMode("EXISTING")}
              >
                Use existing applicant
              </Button>
              <Button
                type="button"
                size="sm"
                variant={convertMode === "NEW" ? "default" : "outline"}
                onClick={() => setConvertMode("NEW")}
              >
                Create new applicant
              </Button>
            </div>

            <form action={convertAction} className="grid gap-3 md:grid-cols-2">
              <input type="hidden" name="institutionId" value={institutionId} />
              <input type="hidden" name="leadId" value={lead.id} />
              <input type="hidden" name="mode" value={convertMode} />

              <div className="space-y-1 md:col-span-2">
                <label
                  htmlFor="admissionProgramOfferingId"
                  className="text-xs font-semibold uppercase"
                >
                  Programme offering
                </label>
                <select
                  id="admissionProgramOfferingId"
                  name="admissionProgramOfferingId"
                  required
                  className="h-10 w-full rounded border border-[var(--issm-border)] bg-white px-3 text-sm"
                  defaultValue={lead.admission_program_offering_id ?? ""}
                >
                  <option value="" disabled>
                    Select OPEN offering
                  </option>
                  {openOfferings.map((offering) => (
                    <option key={offering.id} value={offering.id}>
                      {offering.label}
                    </option>
                  ))}
                </select>
              </div>

              {convertMode === "EXISTING" ? (
                <div className="space-y-1 md:col-span-2">
                  <label htmlFor="applicantId" className="text-xs font-semibold uppercase">
                    Existing applicant
                  </label>
                  <select
                    id="applicantId"
                    name="applicantId"
                    required
                    className="h-10 w-full rounded border border-[var(--issm-border)] bg-white px-3 text-sm"
                    defaultValue={matchingApplicants[0]?.id ?? ""}
                  >
                    <option value="" disabled>
                      Select applicant
                    </option>
                    {matchingApplicants.map((applicant) => (
                      <option key={applicant.id} value={applicant.id}>
                        {admissionLeadDisplayName(applicant)} · {applicant.mobile} ·{" "}
                        {applicant.email}
                      </option>
                    ))}
                  </select>
                  {matchingApplicants.length === 0 ? (
                    <p className="text-sm text-[var(--issm-muted)]">
                      No matching ACTIVE applicants found for this mobile/email. Create a new
                      applicant instead.
                    </p>
                  ) : null}
                </div>
              ) : (
                <>
                  <div className="space-y-1">
                    <label htmlFor="firstName" className="text-xs font-semibold uppercase">
                      First name
                    </label>
                    <Input id="firstName" name="firstName" defaultValue={lead.first_name} required />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="middleName" className="text-xs font-semibold uppercase">
                      Middle name
                    </label>
                    <Input
                      id="middleName"
                      name="middleName"
                      defaultValue={lead.middle_name ?? ""}
                    />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="lastName" className="text-xs font-semibold uppercase">
                      Last name
                    </label>
                    <Input id="lastName" name="lastName" defaultValue={lead.last_name} required />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="mobile" className="text-xs font-semibold uppercase">
                      Mobile
                    </label>
                    <Input id="mobile" name="mobile" defaultValue={lead.mobile} required />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="email" className="text-xs font-semibold uppercase">
                      Email
                    </label>
                    <Input
                      id="email"
                      name="email"
                      type="email"
                      defaultValue={lead.email ?? ""}
                      required
                    />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="alternateMobile" className="text-xs font-semibold uppercase">
                      Alternate mobile
                    </label>
                    <Input
                      id="alternateMobile"
                      name="alternateMobile"
                      defaultValue={lead.alternate_mobile ?? ""}
                    />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="dateOfBirth" className="text-xs font-semibold uppercase">
                      Date of birth
                    </label>
                    <Input id="dateOfBirth" name="dateOfBirth" type="date" />
                  </div>
                </>
              )}

              {convertResult && !convertResult.ok ? (
                <p className="md:col-span-2 text-sm text-red-700" role="alert">
                  {convertResult.message}
                </p>
              ) : null}
              <div className="md:col-span-2">
                <Button
                  type="submit"
                  disabled={
                    convertPending ||
                    openOfferings.length === 0 ||
                    (convertMode === "EXISTING" && matchingApplicants.length === 0)
                  }
                >
                  {convertPending ? "Converting…" : "Convert lead"}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
