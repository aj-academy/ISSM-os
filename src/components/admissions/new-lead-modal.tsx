"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AdmissionsModal } from "@/components/admissions/ui/modal";
import {
  AdmissionsErrorState,
  AdmissionsField,
  admissionsControlClassName,
  admissionsTextareaClassName,
} from "@/components/admissions/ui";
import {
  createLeadAction,
  type AdmissionsLeadsActionResult,
} from "@/server/actions/admissions-leads";
import type { AdmissionLeadSourceOption } from "@/lib/admissions/lead-source-catalogue";
import {
  ADMISSION_LEAD_SOURCE_LABELS,
  ADMISSION_LEAD_SOURCES,
  admissionLeadDisplayName,
  type AdmissionApplicant,
  type AdmissionLead,
} from "@/types/admissions";

type StaffOption = { id: string; full_name: string; email: string; role_code: string };
type ProgrammeOption = { id: string; code: string; name: string };
type OfferingOption = { id: string; label: string };

export function NewLeadModal({
  open,
  onClose,
  institutionId,
  canManageLeadOps: _canManageLeadOps,
  canAssignLeads = false,
  staffOptions,
  programmes,
  openOfferings,
  activeSources,
  duplicateLeads,
  duplicateApplicants,
  restrictedDuplicateCount = 0,
  onCheckDuplicates,
  checkingDuplicates,
}: {
  open: boolean;
  onClose: () => void;
  institutionId: string;
  canManageLeadOps: boolean;
  canAssignLeads?: boolean;
  staffOptions: StaffOption[];
  programmes: ProgrammeOption[];
  openOfferings: OfferingOption[];
  /** Active catalogue sources; falls back to seeded enum when empty (pre-migration). */
  activeSources?: AdmissionLeadSourceOption[];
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
    > & { assigned_to_name?: string | null }
  >;
  duplicateApplicants: AdmissionApplicant[];
  /** Matches found institution-wide that this user cannot open (no PII exposed). */
  restrictedDuplicateCount?: number;
  onCheckDuplicates: (mobile: string, email: string) => void;
  checkingDuplicates?: boolean;
}) {
  const sourceOptions =
    activeSources && activeSources.length > 0
      ? activeSources.map((source) => ({ code: source.code, name: source.name }))
      : ADMISSION_LEAD_SOURCES.map((code) => ({
          code,
          name: ADMISSION_LEAD_SOURCE_LABELS[code],
        }));
  const defaultSource =
    sourceOptions.find((source) => source.code === "OTHER")?.code ??
    sourceOptions[0]?.code ??
    "OTHER";
  const router = useRouter();
  const [toast, setToast] = useState<{ id: string; message: string } | null>(null);
  const hasDuplicates =
    duplicateLeads.length > 0 ||
    duplicateApplicants.length > 0 ||
    restrictedDuplicateCount > 0;

  const [createResult, createAction, createPending] = useActionState(
    async (_prev: AdmissionsLeadsActionResult | null, formData: FormData) => {
      const result = await createLeadAction(formData);
      if (result.ok && result.id) {
        const message =
          result.outcome === "EXISTING_LEAD"
            ? result.message ||
              "This lead already exists in the ISSM Admissions CRM. The concerned team members will be notified."
            : result.message || "Lead created successfully";
        setToast({ id: result.id, message });
        onClose();
        // Navigate to the lead detail so active list filters cannot hide it.
        router.push(`/admissions/leads/${result.id}`);
        router.refresh();
      }
      return result;
    },
    null,
  );

  return (
    <>
      <AdmissionsModal
        open={open}
        onClose={onClose}
        title="New Lead"
        description="Fast enquiry capture. Check for duplicates before creating."
        size="lg"
        footer={
          <>
            <Button type="button" variant="ghost" size="sm" onClick={onClose} disabled={createPending}>
              Cancel
            </Button>
            <Button type="submit" form="new-lead-form" size="sm" disabled={createPending} loading={createPending} loadingLabel="Saving…">
              Create Lead
            </Button>
          </>
        }
      >
        <div className="space-y-5">
          <form data-issm-confirm="save"
            className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end"
            onSubmit={(event) => {
              event.preventDefault();
              const formData = new FormData(event.currentTarget);
              onCheckDuplicates(
                String(formData.get("draftMobile") ?? ""),
                String(formData.get("draftEmail") ?? ""),
              );
            }}
          >
            <AdmissionsField id="draftMobile" label="Mobile">
              <Input id="draftMobile" name="draftMobile" placeholder="Check duplicates" />
            </AdmissionsField>
            <AdmissionsField id="draftEmail" label="Email">
              <Input id="draftEmail" name="draftEmail" type="email" placeholder="Optional" />
            </AdmissionsField>
            <Button type="submit" variant="outline" size="sm" disabled={checkingDuplicates}>
              {checkingDuplicates ? "Checking…" : "Check duplicates"}
            </Button>
          </form>

          {hasDuplicates ? (
            <div
              className="space-y-3 rounded-lg border border-[var(--issm-amber)]/50 bg-[var(--issm-amber)]/10 p-3"
              role="status"
            >
              <p className="m-0 text-sm font-semibold text-[var(--issm-ink)]">
                Possible existing lead
              </p>
              {restrictedDuplicateCount > 0 ? (
                <p className="m-0 text-sm text-[var(--issm-ink)]">
                  {
                    "This lead already exists in the ISSM Admissions CRM. The concerned team members will be notified. Please contact the Admissions Admin if reassignment is required."
                  }
                </p>
              ) : null}
              {duplicateLeads.map((lead) => (
                <div
                  key={lead.id}
                  className="flex flex-wrap items-center justify-between gap-2 text-sm"
                >
                  <div>
                    <span className="font-semibold">{admissionLeadDisplayName(lead)}</span>
                    <span className="text-[var(--issm-muted)]">
                      {" "}
                      · {lead.mobile} · {lead.status}
                      {lead.assigned_to_name
                        ? ` · ${lead.assigned_to_name}`
                        : ""}
                    </span>
                  </div>
                  <Button asChild size="sm" variant="outline">
                    <Link href={`/admissions/leads/${lead.id}`}>Open Existing Lead</Link>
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
                Cancel or open the existing record. Continue only for a legitimate repeat enquiry.
              </p>
            </div>
          ) : null}

          <form data-issm-confirm="save" id="new-lead-form" action={createAction} className="space-y-4">
            <input type="hidden" name="institutionId" value={institutionId} />
            <div className="grid gap-3 sm:grid-cols-2">
              <AdmissionsField id="firstName" label="Lead name (first)" required>
                <Input id="firstName" name="firstName" required autoComplete="given-name" />
              </AdmissionsField>
              <AdmissionsField id="lastName" label="Last name" required>
                <Input id="lastName" name="lastName" required autoComplete="family-name" />
              </AdmissionsField>
              <AdmissionsField id="middleName" label="Middle name">
                <Input id="middleName" name="middleName" />
              </AdmissionsField>
              <AdmissionsField id="mobile" label="Mobile number" required>
                <Input id="mobile" name="mobile" required inputMode="tel" autoComplete="tel" />
              </AdmissionsField>
              <AdmissionsField
                id="alternateMobile"
                label="Alternate mobile"
                help="Optional second contact number. Stored on the lead record."
              >
                <Input
                  id="alternateMobile"
                  name="alternateMobile"
                  inputMode="tel"
                  autoComplete="tel"
                  placeholder="Optional"
                />
              </AdmissionsField>
              <AdmissionsField id="email" label="Email">
                <Input id="email" name="email" type="email" />
              </AdmissionsField>
              <AdmissionsField
                id="source"
                label="Source"
                required
                help="Select an approved acquisition source. New sources are managed in Settings → Lead Sources."
              >
                <select
                  id="source"
                  name="source"
                  required
                  className={admissionsControlClassName}
                  defaultValue={defaultSource}
                >
                  {sourceOptions.map((source) => (
                    <option key={source.code} value={source.code}>
                      {source.name}
                    </option>
                  ))}
                </select>
              </AdmissionsField>
              <AdmissionsField id="programmeId" label="Programme / Interest">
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
              <AdmissionsField id="admissionProgramOfferingId" label="Programme offering">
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
              {canAssignLeads ? (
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
              <AdmissionsField id="nextFollowUpAt" label="Follow-up">
                <Input id="nextFollowUpAt" name="nextFollowUpAt" type="datetime-local" />
              </AdmissionsField>
            </div>
            <AdmissionsField id="enquirySummary" label="Notes">
              <textarea
                id="enquirySummary"
                name="enquirySummary"
                rows={3}
                className={admissionsTextareaClassName}
              />
            </AdmissionsField>

            {createResult && !createResult.ok ? (
              <AdmissionsErrorState
                title="Could not create lead"
                description={createResult.message}
              />
            ) : null}
          </form>
        </div>
      </AdmissionsModal>

      {toast ? (
        <div
          className="fixed bottom-4 right-4 z-[90] max-w-sm rounded-lg border border-[var(--issm-line)] bg-[var(--issm-surface)] px-4 py-3 shadow-lg"
          role="status"
        >
          <p className="m-0 text-sm font-semibold text-[var(--issm-ink)]">{toast.message}</p>
          <div className="mt-2 flex gap-2">
            <Button asChild size="sm" variant="outline">
              <Link href={`/admissions/leads/${toast.id}`}>Open Lead</Link>
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setToast(null)}>
              Dismiss
            </Button>
          </div>
        </div>
      ) : null}
    </>
  );
}
