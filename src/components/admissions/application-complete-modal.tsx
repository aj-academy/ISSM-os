"use client";

import { startTransition, useActionState, useMemo, useRef, useState } from "react";
import { useActionResultToast } from "@/components/feedback/use-action-result-toast";
import { AlertCircle, CheckCircle2, ChevronLeft, ChevronRight, FileCheck2, ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  AdmissionsField,
  AdmissionsModal,
  AdmissionsStatusBadge,
  admissionsControlClassName,
  toneForApplicationStatus,
} from "@/components/admissions/ui";
import { formatDisplayDate } from "@/lib/datetime/display-format";
import {
  cancelApplicationAction,
  submitApplicationAction,
  updateDraftApplicationAction,
} from "@/server/actions/admissions-applications";
import { setApplicationAwardingUniversityAction } from "@/server/actions/admissions-awarding-universities";
import {
  ADMISSION_APPLICATION_TRANSITIONS,
  admissionApplicantDisplayName,
  type AdmissionApplicationDetail,
} from "@/types/admissions";

export type ApplicationCompleteModalMode = "complete" | "university" | "cancel";

type OfferingOption = {
  id: string;
  label: string;
};

type UniversityOption = {
  id: string;
  name: string;
  code: string;
};

type WizardStep = "details" | "confirm";

export function ApplicationCompleteModal({
  open,
  initialMode = "complete",
  onClose,
  onMutated,
  application,
  institutionId,
  campusLabel,
  openOfferings,
  offeringUniversities,
  canEditAwardingUniversity,
  universityLocked,
  universityChangeBlockedByOffer,
  blockingOfferLabel,
  institutionTimeZone,
}: {
  open: boolean;
  initialMode?: ApplicationCompleteModalMode;
  onClose: () => void;
  onMutated: (opts?: { submitted?: boolean }) => void;
  application: AdmissionApplicationDetail;
  institutionId: string;
  campusLabel: string;
  openOfferings: OfferingOption[];
  offeringUniversities: UniversityOption[];
  canEditAwardingUniversity: boolean;
  universityLocked: boolean;
  universityChangeBlockedByOffer: boolean;
  blockingOfferLabel: string | null;
  institutionTimeZone?: string | null;
}) {
  const isDraft = application.status === "DRAFT";
  const allowed = ADMISSION_APPLICATION_TRANSITIONS[application.status];
  const canSubmit = allowed.includes("SUBMITTED");
  const canCancel = allowed.includes("CANCELLED");

  const defaultUniversityId =
    application.awarding_university_id ??
    (offeringUniversities.length === 1 ? offeringUniversities[0]!.id : "");

  const [mode, setMode] = useState<ApplicationCompleteModalMode>(initialMode);
  const [step, setStep] = useState<WizardStep>("details");
  const [selectedOfferingId, setSelectedOfferingId] = useState(
    application.admission_program_offering_id,
  );
  const [selectedUniversityId, setSelectedUniversityId] = useState(defaultUniversityId);
  const [universityReason, setUniversityReason] = useState("");
  const [confirmCancelStep, setConfirmCancelStep] = useState(false);

  const [busyAction, setBusyAction] = useState<
    "save" | "submit" | "cancel" | "university" | null
  >(null);
  const busyRef = useRef(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [toastResult, dispatchToast] = useActionState(
    async (
      _prev: { ok: boolean; message?: string } | null,
      next: { ok: boolean; message?: string },
    ) => next,
    null,
  );
  useActionResultToast(toastResult);

  const applicantName = admissionApplicantDisplayName({
    first_name: application.applicant_first_name,
    middle_name: application.applicant_middle_name,
    last_name: application.applicant_last_name,
  });

  const selectedOfferingLabel = useMemo(() => {
    const found = openOfferings.find((o) => o.id === selectedOfferingId);
    if (found) return found.label;
    return `${application.programme_code} · ${application.programme_name} (${application.intake_name})`;
  }, [openOfferings, selectedOfferingId, application]);

  const selectedUniversityLabel = useMemo(() => {
    const found = offeringUniversities.find((u) => u.id === selectedUniversityId);
    if (found) return found.code ? `${found.name} (${found.code})` : found.name;
    if (application.awarding_university_name) {
      return application.awarding_university_code
        ? `${application.awarding_university_name} (${application.awarding_university_code})`
        : application.awarding_university_name;
    }
    return "Not selected";
  }, [offeringUniversities, selectedUniversityId, application]);

  const missingItems = useMemo(() => {
    const issues: string[] = [];
    if (!applicantName.trim()) issues.push("Applicant name is missing.");
    if (!application.applicant_email?.trim()) issues.push("Applicant email is required.");
    if (!application.applicant_mobile?.trim()) issues.push("Applicant mobile number is required.");
    if (!selectedOfferingId) issues.push("Programme offering is required.");
    if (offeringUniversities.length > 1 && !selectedUniversityId) {
      issues.push("Awarding university must be selected for this programme offering.");
    }
    if (offeringUniversities.length === 0 && !application.awarding_university_id) {
      issues.push(
        "No active awarding university is mapped to this offering (configure in Admissions Setup).",
      );
    }
    return issues;
  }, [
    applicantName,
    application.applicant_email,
    application.applicant_mobile,
    application.awarding_university_id,
    selectedOfferingId,
    selectedUniversityId,
    offeringUniversities.length,
  ]);

  const isDirty =
    selectedOfferingId !== application.admission_program_offering_id ||
    (selectedUniversityId || "") !== (application.awarding_university_id || "");

  async function saveDraftInternal(): Promise<boolean> {
    if (busyRef.current) return false;
    busyRef.current = true;
    setBusyAction("save");
    setErrorMessage(null);
    setSuccessMessage(null);
    try {
      const fd = new FormData();
      fd.set("institutionId", institutionId);
      fd.set("id", application.id);
      fd.set("admissionProgramOfferingId", selectedOfferingId);
      if (selectedUniversityId) fd.set("awardingUniversityId", selectedUniversityId);
      const result = await updateDraftApplicationAction(fd);
      startTransition(() => dispatchToast(result));
      if (!result.ok) {
        setErrorMessage(result.message || "Could not save draft.");
        return false;
      }
      setSuccessMessage(result.message || "Draft saved.");
      onMutated();
      return true;
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Could not save draft.");
      return false;
    } finally {
      busyRef.current = false;
      setBusyAction(null);
    }
  }

  async function handleProceedToConfirm() {
    if (missingItems.length > 0) {
      setErrorMessage("Please resolve the required fields before continuing.");
      return;
    }
    if (isDraft && isDirty) {
      const saved = await saveDraftInternal();
      if (!saved) return;
    }
    setErrorMessage(null);
    setStep("confirm");
  }

  async function handleSubmitApplication() {
    if (busyRef.current) return;
    if (missingItems.length > 0) {
      setErrorMessage("Required fields are incomplete.");
      setStep("details");
      return;
    }
    busyRef.current = true;
    setBusyAction("submit");
    setErrorMessage(null);
    setSuccessMessage(null);
    try {
      const fd = new FormData();
      fd.set("institutionId", institutionId);
      fd.set("id", application.id);
      const result = await submitApplicationAction(fd);
      startTransition(() => dispatchToast(result));
      if (!result.ok) {
        setErrorMessage(result.message || "Could not submit application.");
        return;
      }
      setSuccessMessage("Application submitted. Updating admission stage…");
      onMutated({ submitted: true });
      onClose();
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Could not submit application.");
    } finally {
      busyRef.current = false;
      setBusyAction(null);
    }
  }

  async function handleCancelApplication() {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusyAction("cancel");
    setErrorMessage(null);
    setSuccessMessage(null);
    try {
      const fd = new FormData();
      fd.set("institutionId", institutionId);
      fd.set("id", application.id);
      const result = await cancelApplicationAction(fd);
      startTransition(() => dispatchToast(result));
      if (!result.ok) {
        setErrorMessage(result.message || "Could not cancel application.");
        return;
      }
      setSuccessMessage("Application cancelled.");
      onMutated();
      onClose();
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Could not cancel application.");
    } finally {
      busyRef.current = false;
      setBusyAction(null);
    }
  }

  async function handleUpdateUniversity() {
    if (busyRef.current) return;
    if (!selectedUniversityId) {
      setErrorMessage("Select an awarding university.");
      return;
    }
    busyRef.current = true;
    setBusyAction("university");
    setErrorMessage(null);
    setSuccessMessage(null);
    try {
      const fd = new FormData();
      fd.set("institutionId", institutionId);
      fd.set("applicationId", application.id);
      fd.set("awardingUniversityId", selectedUniversityId);
      if (universityReason.trim()) fd.set("reason", universityReason.trim());
      const result = await setApplicationAwardingUniversityAction(fd);
      startTransition(() => dispatchToast(result));
      if (!result.ok) {
        setErrorMessage(result.message || "Could not update awarding university.");
        return;
      }
      setSuccessMessage(result.message || "Awarding university updated.");
      onMutated();
      onClose();
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : "Could not update awarding university.",
      );
    } finally {
      busyRef.current = false;
      setBusyAction(null);
    }
  }

  const title =
    mode === "university"
      ? "Change awarding university"
      : mode === "cancel"
        ? "Cancel application"
        : isDraft
          ? step === "confirm"
            ? "Confirm & submit application"
            : "Complete application"
          : "Application actions";

  const description = `${applicantName || "Applicant"} · ${application.application_number}`;

  return (
    <AdmissionsModal
      open={open}
      onClose={() => {
        if (!busyRef.current) onClose();
      }}
      title={title}
      description={description}
      size="lg"
    >
      <div className="space-y-4" data-application-complete-modal="true">
        {/* Compact wizard step indicator for DRAFT */}
        {mode === "complete" && isDraft ? (
          <div className="flex items-center gap-2 rounded-lg border border-[var(--issm-line)] bg-[var(--issm-bg)]/60 px-3 py-2 text-xs">
            <span
              className={`inline-flex items-center gap-1.5 font-semibold ${
                step === "details" ? "text-[var(--issm-navy)]" : "text-emerald-700"
              }`}
            >
              <span className="inline-flex h-5 w-5 items-center justify-center rounded-full border border-current text-[11px]">
                1
              </span>
              Review &amp; edit draft
            </span>
            <ChevronRight className="h-3.5 w-3.5 text-[var(--issm-muted)]" aria-hidden />
            <span
              className={`inline-flex items-center gap-1.5 font-semibold ${
                step === "confirm" ? "text-[var(--issm-navy)]" : "text-[var(--issm-muted)]"
              }`}
            >
              <span className="inline-flex h-5 w-5 items-center justify-center rounded-full border border-current text-[11px]">
                2
              </span>
              Confirm &amp; submit
            </span>
            <div className="ml-auto">
              <AdmissionsStatusBadge
                domain="application"
                value={application.status}
                tone={toneForApplicationStatus(application.status)}
              />
            </div>
          </div>
        ) : null}

        {errorMessage ? (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-800"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            <span>{errorMessage}</span>
          </div>
        ) : null}

        {successMessage ? (
          <div
            role="status"
            className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-sm text-emerald-800"
          >
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            <span>{successMessage}</span>
          </div>
        ) : null}

        {/* DRAFT STEP 1: Review & edit draft */}
        {mode === "complete" && isDraft && step === "details" ? (
          <div className="space-y-4">
            {missingItems.length > 0 ? (
              <div
                className="rounded-lg border border-amber-300 bg-amber-50/80 px-3 py-2.5 text-xs text-amber-950"
                data-missing-fields="true"
              >
                <p className="m-0 font-semibold">Missing required information</p>
                <ul className="m-0 mt-1 list-disc space-y-0.5 pl-4">
                  {missingItems.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
            ) : null}

            <div className="grid gap-3 rounded-lg border border-[var(--issm-line)] bg-[var(--issm-bg)]/40 p-3 sm:grid-cols-2">
              <div>
                <p className="m-0 text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
                  Applicant <span className="text-red-600">*</span>
                </p>
                <p className="m-0 mt-0.5 text-sm font-semibold text-[var(--issm-ink)]">
                  {applicantName || "Missing"}
                </p>
              </div>
              <div>
                <p className="m-0 text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
                  Campus
                </p>
                <p className="m-0 mt-0.5 text-sm font-semibold text-[var(--issm-ink)]">
                  {campusLabel || "—"}
                </p>
              </div>
              <div>
                <p className="m-0 text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
                  Email <span className="text-red-600">*</span>
                </p>
                <p className="m-0 mt-0.5 text-sm text-[var(--issm-ink)]">
                  {application.applicant_email || "Missing"}
                </p>
              </div>
              <div>
                <p className="m-0 text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
                  Mobile <span className="text-red-600">*</span>
                </p>
                <p className="m-0 mt-0.5 text-sm text-[var(--issm-ink)]">
                  {application.applicant_mobile || "Missing"}
                </p>
              </div>
              <div>
                <p className="m-0 text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
                  Alternate mobile (optional)
                </p>
                <p className="m-0 mt-0.5 text-xs text-[var(--issm-muted)]">
                  {application.applicant_alternate_mobile || "Not provided"}
                </p>
              </div>
              <div>
                <p className="m-0 text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
                  Date of birth (optional)
                </p>
                <p className="m-0 mt-0.5 text-xs text-[var(--issm-muted)]">
                  {application.applicant_date_of_birth
                    ? formatDisplayDate(application.applicant_date_of_birth, {
                        timeZone: institutionTimeZone ?? undefined,
                      })
                    : "Not provided"}
                </p>
              </div>
            </div>

            <div className="space-y-3">
              <AdmissionsField
                id="modal-offering"
                label="Programme offering"
                required
                help="Required. Select the active programme and intake for this application."
              >
                <select
                  id="modal-offering"
                  value={selectedOfferingId}
                  onChange={(e) => setSelectedOfferingId(e.target.value)}
                  className={admissionsControlClassName}
                  disabled={busyAction !== null}
                >
                  {openOfferings.map((offering) => (
                    <option key={offering.id} value={offering.id}>
                      {offering.label}
                    </option>
                  ))}
                  {!openOfferings.some((o) => o.id === selectedOfferingId) ? (
                    <option value={selectedOfferingId}>
                      Current offering ({application.programme_code} · {application.intake_name})
                    </option>
                  ) : null}
                </select>
              </AdmissionsField>

              <AdmissionsField
                id="modal-awarding-university"
                label="Awarding University"
                required={offeringUniversities.length > 1}
                help={
                  offeringUniversities.length > 1
                    ? "Required before submission."
                    : "Optional if auto-mapped to the single active university."
                }
              >
                {offeringUniversities.length === 0 ? (
                  <p className="m-0 text-xs text-amber-800">
                    No ACTIVE awarding universities are mapped to this offering. Configure them in
                    Admissions Setup.
                  </p>
                ) : (
                  <select
                    id="modal-awarding-university"
                    value={selectedUniversityId}
                    onChange={(e) => setSelectedUniversityId(e.target.value)}
                    className={admissionsControlClassName}
                    disabled={busyAction !== null}
                  >
                    {offeringUniversities.length > 1 ? (
                      <option value="">Select awarding university</option>
                    ) : null}
                    {offeringUniversities.map((university) => (
                      <option key={university.id} value={university.id}>
                        {university.name}
                      </option>
                    ))}
                  </select>
                )}
              </AdmissionsField>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--issm-line)] pt-3">
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={busyAction !== null}
                  loading={busyAction === "save"}
                  loadingLabel="Saving…"
                  onClick={() => void saveDraftInternal()}
                >
                  Save draft
                </Button>
                {canCancel ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="text-red-700 hover:bg-red-50 hover:text-red-800"
                    disabled={busyAction !== null}
                    onClick={() => {
                      setMode("cancel");
                      setConfirmCancelStep(true);
                    }}
                  >
                    Cancel application
                  </Button>
                ) : null}
              </div>
              {canSubmit ? (
                <Button
                  type="button"
                  size="sm"
                  disabled={busyAction !== null || missingItems.length > 0}
                  onClick={() => void handleProceedToConfirm()}
                  data-modal-continue-submit="true"
                >
                  Review &amp; submit
                  <ChevronRight className="ml-1 h-4 w-4" aria-hidden />
                </Button>
              ) : null}
            </div>
          </div>
        ) : null}

        {/* DRAFT STEP 2: Confirmation summary before submission */}
        {mode === "complete" && isDraft && step === "confirm" ? (
          <div className="space-y-4" data-submit-confirmation-summary="true">
            <div className="rounded-lg border border-[var(--issm-brand)]/30 bg-[var(--issm-brand-soft)]/50 p-3.5">
              <div className="flex items-start gap-2.5">
                <FileCheck2 className="mt-0.5 h-5 w-5 shrink-0 text-[var(--issm-navy)]" aria-hidden />
                <div>
                  <p className="m-0 text-sm font-semibold text-[var(--issm-navy)]">
                    Confirm application submission
                  </p>
                  <p className="m-0 mt-0.5 text-xs text-[var(--issm-muted)]">
                    Submitting locks this draft, establishes eligibility, and advances the
                    application to the next configured admission stage.
                  </p>
                </div>
              </div>
            </div>

            <dl className="grid gap-2.5 rounded-lg border border-[var(--issm-line)] bg-[var(--issm-bg)]/40 p-3.5 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-[10px] font-semibold uppercase text-[var(--issm-muted)]">
                  Applicant
                </dt>
                <dd className="m-0 font-semibold">{applicantName}</dd>
              </div>
              <div>
                <dt className="text-[10px] font-semibold uppercase text-[var(--issm-muted)]">
                  Application #
                </dt>
                <dd className="m-0 font-mono text-xs">{application.application_number}</dd>
              </div>
              <div>
                <dt className="text-[10px] font-semibold uppercase text-[var(--issm-muted)]">
                  Contact
                </dt>
                <dd className="m-0 text-xs">
                  {application.applicant_email} · {application.applicant_mobile}
                </dd>
              </div>
              <div>
                <dt className="text-[10px] font-semibold uppercase text-[var(--issm-muted)]">
                  Campus
                </dt>
                <dd className="m-0">{campusLabel || "—"}</dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-[10px] font-semibold uppercase text-[var(--issm-muted)]">
                  Programme Offering
                </dt>
                <dd className="m-0 font-semibold">{selectedOfferingLabel}</dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-[10px] font-semibold uppercase text-[var(--issm-muted)]">
                  Awarding University
                </dt>
                <dd className="m-0 font-semibold">{selectedUniversityLabel}</dd>
              </div>
            </dl>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--issm-line)] pt-3">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busyAction !== null}
                onClick={() => setStep("details")}
              >
                <ChevronLeft className="mr-1 h-4 w-4" aria-hidden />
                Back to edit
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={busyAction !== null}
                loading={busyAction === "submit"}
                loadingLabel="Submitting…"
                onClick={() => void handleSubmitApplication()}
                data-modal-confirm-submit="true"
              >
                Submit application
              </Button>
            </div>
          </div>
        ) : null}

        {/* CHANGE AWARDING UNIVERSITY */}
        {mode === "university" ? (
          <div className="space-y-3">
            {canEditAwardingUniversity ? (
              <>
                <p className="m-0 text-xs text-[var(--issm-muted)]">
                  Issued or accepted offers must be withdrawn before changing the awarding
                  university.
                </p>
                <AdmissionsField id="modal-change-university" label="Awarding University" required>
                  {offeringUniversities.length === 0 ? (
                    <p className="m-0 text-sm text-amber-800">
                      No ACTIVE awarding universities mapped to this offering.
                    </p>
                  ) : (
                    <select
                      id="modal-change-university"
                      value={selectedUniversityId}
                      onChange={(e) => setSelectedUniversityId(e.target.value)}
                      className={admissionsControlClassName}
                      disabled={busyAction !== null}
                    >
                      <option value="" disabled>
                        Select awarding university
                      </option>
                      {offeringUniversities.map((university) => (
                        <option key={university.id} value={university.id}>
                          {university.name}
                        </option>
                      ))}
                    </select>
                  )}
                </AdmissionsField>
                <AdmissionsField id="modal-change-university-reason" label="Reason (optional)">
                  <input
                    id="modal-change-university-reason"
                    value={universityReason}
                    onChange={(e) => setUniversityReason(e.target.value)}
                    maxLength={500}
                    placeholder="Optional audit remark"
                    className={admissionsControlClassName}
                    disabled={busyAction !== null}
                  />
                </AdmissionsField>
                <div className="flex justify-end gap-2 border-t border-[var(--issm-line)] pt-3">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={busyAction !== null}
                    onClick={onClose}
                  >
                    Close
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    disabled={busyAction !== null || offeringUniversities.length === 0}
                    loading={busyAction === "university"}
                    loadingLabel="Updating…"
                    onClick={() => void handleUpdateUniversity()}
                  >
                    Update awarding university
                  </Button>
                </div>
              </>
            ) : (
              <p className="m-0 text-sm text-[var(--issm-muted)]">
                {universityLocked
                  ? "Awarding university is locked after admission confirmation."
                  : universityChangeBlockedByOffer && blockingOfferLabel
                    ? `Withdraw ${blockingOfferLabel} before changing awarding university.`
                    : "You do not have permission to change the awarding university."}
              </p>
            )}
          </div>
        ) : null}

        {/* CANCEL APPLICATION */}
        {mode === "cancel" ? (
          <div className="space-y-4">
            <div className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50/70 p-3.5 text-sm text-red-900">
              <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-red-700" aria-hidden />
              <div>
                <p className="m-0 font-semibold">Cancel this application?</p>
                <p className="m-0 mt-1 text-xs text-red-800">
                  Cancelling stops further admission progression for{" "}
                  <strong>{application.application_number}</strong>. Existing audit and historical
                  records are preserved.
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2 border-t border-[var(--issm-line)] pt-3">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busyAction !== null}
                onClick={() => {
                  if (isDraft && confirmCancelStep) {
                    setMode("complete");
                    setConfirmCancelStep(false);
                  } else {
                    onClose();
                  }
                }}
              >
                Keep application
              </Button>
              <Button
                type="button"
                size="sm"
                variant="destructive"
                disabled={busyAction !== null || !canCancel}
                loading={busyAction === "cancel"}
                loadingLabel="Cancelling…"
                onClick={() => void handleCancelApplication()}
                data-modal-confirm-cancel="true"
              >
                Confirm cancellation
              </Button>
            </div>
          </div>
        ) : null}
      </div>
    </AdmissionsModal>
  );
}
