"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AdmissionsAlertDialog } from "@/components/admissions/ui/alert-dialog";
import { AdmissionsDatePicker } from "@/components/admissions/ui/date-picker";
import { AdmissionsModal } from "@/components/admissions/ui/modal";
import {
  AdmissionsErrorState,
  AdmissionsField,
  admissionsControlClassName,
  admissionsTextareaClassName,
} from "@/components/admissions/ui";
import { canonicalIntakeMobile } from "@/lib/admissions/lead-intake-helpers";
import {
  ADMISSION_LEAD_COLLEGE_DEGREE_OPTIONS,
  ADMISSION_LEAD_COLLEGE_NAME_OPTIONS,
  ADMISSION_LEAD_COLLEGE_OTHER,
} from "@/lib/admissions/lead-college-options";
import { cn } from "@/lib/utils";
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

type FieldErrors = {
  firstName?: string;
  lastName?: string;
  mobile?: string;
  email?: string;
  source?: string;
};

const sharpControlClassName = cn(admissionsControlClassName, "rounded-[2px]");
const sharpTextareaClassName = cn(admissionsTextareaClassName, "rounded-[2px]");
const sharpInputClassName = "rounded-[2px]";
const invalidControlClassName =
  "border-[var(--issm-brand,#d91d52)] focus-visible:border-[var(--issm-brand,#d91d52)] focus-visible:ring-[var(--issm-brand,#d91d52)]/25";

function isValidEmail(value: string) {
  if (!value.trim()) return true;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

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
  initialDraftMobile = "",
  initialDraftEmail = "",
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
  initialDraftMobile?: string;
  initialDraftEmail?: string;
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
  const [mobile, setMobile] = useState(() => canonicalIntakeMobile(initialDraftMobile));
  const [email, setEmail] = useState(initialDraftEmail);
  const [dupAlertOpen, setDupAlertOpen] = useState(false);
  const [followUpDate, setFollowUpDate] = useState("");
  const [collegeNameChoice, setCollegeNameChoice] = useState("");
  const [collegeNameOther, setCollegeNameOther] = useState("");
  const [collegeDegreeChoice, setCollegeDegreeChoice] = useState("");
  const [collegeDegreeOther, setCollegeDegreeOther] = useState("");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [source, setSource] = useState(defaultSource);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [lastCheckedKey, setLastCheckedKey] = useState("");
  const hasDuplicates =
    duplicateLeads.length > 0 ||
    duplicateApplicants.length > 0 ||
    restrictedDuplicateCount > 0;

  // Reset the create form only when the modal opens (not when duplicate URL params refresh).
  const [seenOpen, setSeenOpen] = useState(false);
  const openingNow = open !== seenOpen && open;
  if (open !== seenOpen) {
    setSeenOpen(open);
    if (open) {
      const nextMobile = canonicalIntakeMobile(initialDraftMobile);
      const nextEmail = initialDraftEmail.trim();
      setMobile(nextMobile);
      setEmail(nextEmail);
      setFollowUpDate("");
      setFirstName("");
      setLastName("");
      setSource(defaultSource);
      setFieldErrors({});
      setDupAlertOpen(false);
      setLastCheckedKey(nextMobile.length >= 10 ? `${nextMobile}|${nextEmail}` : "");
    } else {
      setDupAlertOpen(false);
    }
  }

  // Keep mobile/email in sync when duplicate-check navigation returns results.
  const draftSyncKey = `${canonicalIntakeMobile(initialDraftMobile)}|${initialDraftEmail.trim()}`;
  const [syncedDraftKey, setSyncedDraftKey] = useState(draftSyncKey);
  if (open && draftSyncKey !== syncedDraftKey) {
    setSyncedDraftKey(draftSyncKey);
    const nextMobile = canonicalIntakeMobile(initialDraftMobile);
    if (nextMobile) {
      setMobile((current) => (current === nextMobile ? current : nextMobile));
      if (initialDraftEmail.trim()) {
        setEmail((current) =>
          current.trim() === initialDraftEmail.trim() ? current : initialDraftEmail.trim(),
        );
      }
      setLastCheckedKey(`${nextMobile}|${initialDraftEmail.trim()}`);
    }
  }

  // Open the alert when the modal opens onto duplicates, a check finishes, or the match set changes.
  const dupKey = `${duplicateLeads.length}|${duplicateApplicants.length}|${restrictedDuplicateCount}`;
  const [seenDupKey, setSeenDupKey] = useState(dupKey);
  const duplicatesChanged = dupKey !== seenDupKey;
  if (duplicatesChanged) setSeenDupKey(dupKey);
  const [seenChecking, setSeenChecking] = useState(Boolean(checkingDuplicates));
  const checkFinished = seenChecking && !checkingDuplicates;
  if (Boolean(checkingDuplicates) !== seenChecking) {
    setSeenChecking(Boolean(checkingDuplicates));
  }
  if (
    open &&
    !checkingDuplicates &&
    hasDuplicates &&
    (openingNow || checkFinished || duplicatesChanged)
  ) {
    setDupAlertOpen(true);
  }

  function runDuplicateCheck(mobileRaw: string, emailRaw: string, force = false) {
    const nextMobile = canonicalIntakeMobile(mobileRaw);
    const nextEmail = emailRaw.trim();
    if (nextMobile.length < 10) return;
    const key = `${nextMobile}|${nextEmail}`;
    if (!force && key === lastCheckedKey) return;
    setLastCheckedKey(key);
    onCheckDuplicates(nextMobile, nextEmail);
  }

  function onMobileChange(value: string) {
    const digits = value.replace(/\D/g, "").slice(0, 15);
    setMobile(digits);
    if (fieldErrors.mobile) {
      setFieldErrors((prev) => ({ ...prev, mobile: undefined }));
    }
    if (digits.length === 10) {
      runDuplicateCheck(digits, email);
    }
  }

  function validateCreateFields(): FieldErrors {
    const next: FieldErrors = {};
    if (!firstName.trim()) next.firstName = "First name is required.";
    if (!lastName.trim()) next.lastName = "Last name is required.";
    if (mobile.length < 10) next.mobile = "Enter a valid 10-digit mobile number.";
    if (!isValidEmail(email)) next.email = "Enter a valid email address.";
    if (!source.trim()) next.source = "Source is required.";
    return next;
  }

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
        description="Complete the enquiry. Mobile is checked for existing leads after 10 digits."
        size="xl"
        footer={
          <>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="rounded-[2px]"
              onClick={onClose}
              disabled={createPending}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              form="new-lead-form"
              size="sm"
              className="rounded-[2px]"
              disabled={createPending || checkingDuplicates}
              loading={createPending}
              loadingLabel="Saving…"
            >
              Create Lead
            </Button>
          </>
        }
      >
        <div className="mx-auto w-full max-w-3xl space-y-4">
          <form
            data-issm-confirm="save"
            id="new-lead-form"
            action={createAction}
            noValidate
            className="space-y-4"
            onSubmit={(event) => {
              const nextErrors = validateCreateFields();
              setFieldErrors(nextErrors);
              if (Object.keys(nextErrors).length > 0) {
                event.preventDefault();
                return;
              }
              if (mobile.length >= 10) {
                runDuplicateCheck(mobile, email, true);
              }
            }}
          >
            <input type="hidden" name="institutionId" value={institutionId} />
            <input
              type="hidden"
              name="nextFollowUpAt"
              value={followUpDate ? `${followUpDate}T09:00:00` : ""}
            />
            <div className="grid gap-x-4 gap-y-3 sm:grid-cols-2">
              <AdmissionsField
                id="firstName"
                label="Lead name (first)"
                required
                error={fieldErrors.firstName}
              >
                <Input
                  id="firstName"
                  name="firstName"
                  autoComplete="given-name"
                  value={firstName}
                  aria-invalid={Boolean(fieldErrors.firstName)}
                  className={cn(
                    sharpInputClassName,
                    fieldErrors.firstName && invalidControlClassName,
                  )}
                  onChange={(event) => {
                    setFirstName(event.target.value);
                    if (fieldErrors.firstName) {
                      setFieldErrors((prev) => ({ ...prev, firstName: undefined }));
                    }
                  }}
                />
              </AdmissionsField>
              <AdmissionsField
                id="lastName"
                label="Last name"
                required
                error={fieldErrors.lastName}
              >
                <Input
                  id="lastName"
                  name="lastName"
                  autoComplete="family-name"
                  value={lastName}
                  aria-invalid={Boolean(fieldErrors.lastName)}
                  className={cn(
                    sharpInputClassName,
                    fieldErrors.lastName && invalidControlClassName,
                  )}
                  onChange={(event) => {
                    setLastName(event.target.value);
                    if (fieldErrors.lastName) {
                      setFieldErrors((prev) => ({ ...prev, lastName: undefined }));
                    }
                  }}
                />
              </AdmissionsField>
              <AdmissionsField id="middleName" label="Middle name">
                <Input id="middleName" name="middleName" className={sharpInputClassName} />
              </AdmissionsField>
              <AdmissionsField
                id="mobile"
                label="Mobile number"
                required
                error={fieldErrors.mobile}
                help={
                  checkingDuplicates
                    ? "Checking for existing leads…"
                    : "Existing-lead lookup runs automatically after 10 digits."
                }
              >
                <Input
                  id="mobile"
                  name="mobile"
                  inputMode="numeric"
                  autoComplete="tel"
                  maxLength={15}
                  value={mobile}
                  aria-invalid={Boolean(fieldErrors.mobile)}
                  className={cn(
                    sharpInputClassName,
                    fieldErrors.mobile && invalidControlClassName,
                  )}
                  onChange={(event) => onMobileChange(event.target.value)}
                  onBlur={() => {
                    if (mobile.length >= 10) runDuplicateCheck(mobile, email);
                  }}
                />
              </AdmissionsField>
              <AdmissionsField
                id="alternateMobile"
                label="Alternate mobile"
                help="Optional second contact number."
              >
                <Input
                  id="alternateMobile"
                  name="alternateMobile"
                  inputMode="tel"
                  autoComplete="tel"
                  placeholder="Optional"
                  className={sharpInputClassName}
                />
              </AdmissionsField>
              <AdmissionsField id="email" label="Email" error={fieldErrors.email}>
                <Input
                  id="email"
                  name="email"
                  type="email"
                  value={email}
                  aria-invalid={Boolean(fieldErrors.email)}
                  className={cn(
                    sharpInputClassName,
                    fieldErrors.email && invalidControlClassName,
                  )}
                  onChange={(event) => {
                    setEmail(event.target.value);
                    if (fieldErrors.email) {
                      setFieldErrors((prev) => ({ ...prev, email: undefined }));
                    }
                  }}
                  onBlur={() => {
                    if (mobile.length >= 10 && email.trim()) {
                      runDuplicateCheck(mobile, email);
                    }
                  }}
                />
              </AdmissionsField>
              <AdmissionsField
                id="source"
                label="Source"
                required
                error={fieldErrors.source}
                help="Approved acquisition source from Settings → Lead Sources."
              >
                <select
                  id="source"
                  name="source"
                  value={source}
                  aria-invalid={Boolean(fieldErrors.source)}
                  className={cn(
                    sharpControlClassName,
                    fieldErrors.source && invalidControlClassName,
                  )}
                  onChange={(event) => {
                    setSource(event.target.value);
                    if (fieldErrors.source) {
                      setFieldErrors((prev) => ({ ...prev, source: undefined }));
                    }
                  }}
                >
                  <option value="">Select source</option>
                  {sourceOptions.map((option) => (
                    <option key={option.code} value={option.code}>
                      {option.name}
                    </option>
                  ))}
                </select>
              </AdmissionsField>
              <AdmissionsField id="programmeId" label="Programme / Interest">
                <select
                  id="programmeId"
                  name="programmeId"
                  className={sharpControlClassName}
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
                  className={sharpControlClassName}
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
              <AdmissionsField
                id="collegeName"
                label="College name"
                help="Prior / feeder college (optional)."
              >
                <select
                  id="collegeNameChoice"
                  className={sharpControlClassName}
                  value={collegeNameChoice}
                  onChange={(event) => {
                    setCollegeNameChoice(event.target.value);
                    if (event.target.value !== ADMISSION_LEAD_COLLEGE_OTHER) {
                      setCollegeNameOther("");
                    }
                  }}
                >
                  <option value="">Select college</option>
                  {ADMISSION_LEAD_COLLEGE_NAME_OPTIONS.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
                <input
                  type="hidden"
                  name="collegeName"
                  value={
                    collegeNameChoice === ADMISSION_LEAD_COLLEGE_OTHER
                      ? collegeNameOther.trim()
                      : collegeNameChoice
                  }
                />
                {collegeNameChoice === ADMISSION_LEAD_COLLEGE_OTHER ? (
                  <Input
                    id="collegeNameOther"
                    value={collegeNameOther}
                    onChange={(event) => setCollegeNameOther(event.target.value)}
                    placeholder="Enter college name"
                    className={cn(sharpInputClassName, "mt-2")}
                    maxLength={160}
                  />
                ) : null}
              </AdmissionsField>
              <AdmissionsField
                id="collegeDegree"
                label="College degree"
                help="Prior degree / qualification (optional)."
              >
                <select
                  id="collegeDegreeChoice"
                  className={sharpControlClassName}
                  value={collegeDegreeChoice}
                  onChange={(event) => {
                    setCollegeDegreeChoice(event.target.value);
                    if (event.target.value !== ADMISSION_LEAD_COLLEGE_OTHER) {
                      setCollegeDegreeOther("");
                    }
                  }}
                >
                  <option value="">Select degree</option>
                  {ADMISSION_LEAD_COLLEGE_DEGREE_OPTIONS.map((degree) => (
                    <option key={degree} value={degree}>
                      {degree}
                    </option>
                  ))}
                </select>
                <input
                  type="hidden"
                  name="collegeDegree"
                  value={
                    collegeDegreeChoice === ADMISSION_LEAD_COLLEGE_OTHER
                      ? collegeDegreeOther.trim()
                      : collegeDegreeChoice
                  }
                />
                {collegeDegreeChoice === ADMISSION_LEAD_COLLEGE_OTHER ? (
                  <Input
                    id="collegeDegreeOther"
                    value={collegeDegreeOther}
                    onChange={(event) => setCollegeDegreeOther(event.target.value)}
                    placeholder="Enter degree"
                    className={cn(sharpInputClassName, "mt-2")}
                    maxLength={80}
                  />
                ) : null}
              </AdmissionsField>
              {canAssignLeads ? (
                <AdmissionsField id="assignedToUserId" label="Assigned staff">
                  <select
                    id="assignedToUserId"
                    name="assignedToUserId"
                    className={sharpControlClassName}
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
                <div className="h-10 overflow-visible rounded-[2px] border border-[var(--issm-line)] bg-white">
                  <AdmissionsDatePicker
                    value={followUpDate}
                    onChange={setFollowUpDate}
                    placeholder="Select follow-up date"
                    aria-label="Follow-up date"
                  />
                </div>
              </AdmissionsField>
            </div>
            <AdmissionsField id="enquirySummary" label="Notes">
              <textarea
                id="enquirySummary"
                name="enquirySummary"
                rows={3}
                className={sharpTextareaClassName}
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

      <AdmissionsAlertDialog
        open={dupAlertOpen && hasDuplicates}
        onClose={() => setDupAlertOpen(false)}
        title="Possible existing lead"
        description="This mobile already matches an enquiry in Admissions CRM."
        acknowledgeLabel="Got it"
        size="md"
      >
        <div className="space-y-3">
          {restrictedDuplicateCount > 0 ? (
            <p className="m-0 border border-[var(--issm-line)] bg-[var(--issm-bg)] px-3 py-2 text-[13px] text-[var(--issm-ink)]">
              {
                "This lead already exists in the ISSM Admissions CRM. The concerned team members will be notified. Please contact the Admissions Admin if reassignment is required."
              }
            </p>
          ) : null}
          {duplicateLeads.map((lead) => (
            <div
              key={lead.id}
              className="flex flex-wrap items-center justify-between gap-2 border border-[var(--issm-line)] px-3 py-2.5 text-sm"
            >
              <div className="min-w-0">
                <span className="font-semibold text-[var(--issm-ink)]">
                  {admissionLeadDisplayName(lead)}
                </span>
                <span className="block text-[12px] text-[var(--issm-muted)] sm:inline sm:pl-1">
                  {lead.mobile} · {lead.status}
                  {lead.assigned_to_name ? ` · ${lead.assigned_to_name}` : ""}
                </span>
              </div>
              <Button asChild size="sm" variant="outline" className="rounded-[2px]">
                <Link href={`/admissions/leads/${lead.id}`}>Open Existing Lead</Link>
              </Button>
            </div>
          ))}
          {duplicateApplicants.map((applicant) => (
            <div
              key={applicant.id}
              className="flex flex-wrap items-center justify-between gap-2 border border-[var(--issm-line)] px-3 py-2.5 text-sm"
            >
              <div className="min-w-0">
                Applicant · {admissionLeadDisplayName(applicant)} · {applicant.mobile}
              </div>
              <Button asChild size="sm" variant="outline" className="rounded-[2px]">
                <Link href={`/admissions/applicants/${applicant.id}`}>Open applicant</Link>
              </Button>
            </div>
          ))}
          <p className="m-0 text-[12px] text-[var(--issm-muted)]">
            Open the existing record, or continue only for a legitimate repeat enquiry.
          </p>
        </div>
      </AdmissionsAlertDialog>

      {toast ? (
        <div
          className="fixed bottom-4 right-4 z-[90] max-w-sm rounded-[2px] border border-[var(--issm-line)] bg-[var(--issm-surface)] px-4 py-3 shadow-lg"
          role="status"
        >
          <p className="m-0 text-sm font-semibold text-[var(--issm-ink)]">{toast.message}</p>
          <div className="mt-2 flex gap-2">
            <Button asChild size="sm" variant="outline" className="rounded-[2px]">
              <Link href={`/admissions/leads/${toast.id}`}>Open Lead</Link>
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="rounded-[2px]"
              onClick={() => setToast(null)}
            >
              Dismiss
            </Button>
          </div>
        </div>
      ) : null}
    </>
  );
}
