"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AdmissionsModal } from "@/components/admissions/ui/modal";
import {
  AdmissionsErrorState,
  AdmissionsField,
  admissionsControlClassName,
} from "@/components/admissions/ui";
import { IssmLoader } from "@/components/ux/issm-loader";
import {
  leadEditDraftFromLead,
  leadEditNameLabel,
  validateLeadEditDraft,
  type LeadEditDraft,
  type LeadEditFieldErrors,
} from "@/lib/admissions/lead-edit";
import type { AdmissionLeadListItem } from "@/types/admissions";
import {
  loadLeadEditCataloguesAction,
  updateLeadDetailsAction,
  type AdmissionsLeadsActionResult,
} from "@/server/actions/admissions-leads";

type ProgrammeOption = { id: string; code: string; name: string };
type OfferingOption = { id: string; programmeId: string; label: string };

export function EditLeadModal({
  open,
  lead,
  institutionId,
  onClose,
  onSaved,
}: {
  open: boolean;
  lead: AdmissionLeadListItem;
  institutionId: string;
  onClose: () => void;
  onSaved: (result: AdmissionsLeadsActionResult) => void;
}) {
  const initialDraft = useMemo(() => leadEditDraftFromLead(lead), [lead]);
  const [draft, setDraft] = useState<LeadEditDraft>(initialDraft);
  const [fieldErrors, setFieldErrors] = useState<LeadEditFieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [programmes, setProgrammes] = useState<ProgrammeOption[]>([]);
  const [offerings, setOfferings] = useState<OfferingOption[]>([]);
  const [cataloguesLoading, setCataloguesLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [, startTransition] = useTransition();

  const offeringsForProgramme = draft.programmeId
    ? offerings.filter((row) => !row.programmeId || row.programmeId === draft.programmeId)
    : offerings;

  useEffect(() => {
    if (!open) return;
    setDraft(leadEditDraftFromLead(lead));
    setFieldErrors({});
    setFormError(null);
    setCataloguesLoading(true);
    startTransition(() => {
      void loadLeadEditCataloguesAction(lead.id)
        .then((result) => {
          if (result.ok && result.catalogues) {
            setProgrammes(result.catalogues.programmes);
            setOfferings(result.catalogues.offerings);
          } else {
            setFormError(result.message || "Unable to load programme options.");
          }
        })
        .finally(() => setCataloguesLoading(false));
    });
  }, [open, lead]);

  function updateField<K extends keyof LeadEditDraft>(key: K, value: LeadEditDraft[K]) {
    setDraft((prev) => {
      const next = { ...prev, [key]: value };
      if (key === "programmeId" && prev.admissionProgramOfferingId) {
        const stillValid = offerings.some(
          (row) =>
            row.id === prev.admissionProgramOfferingId &&
            (!value || !row.programmeId || row.programmeId === value),
        );
        if (!stillValid) next.admissionProgramOfferingId = "";
      }
      return next;
    });
    setFieldErrors((prev) => ({ ...prev, [key]: undefined }));
  }

  async function handleSave() {
    if (saving) return;
    const errors = validateLeadEditDraft(draft);
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      setFormError("Please correct the highlighted fields.");
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      const formData = new FormData();
      formData.set("id", lead.id);
      formData.set("institutionId", institutionId);
      formData.set("firstName", draft.firstName);
      formData.set("lastName", draft.lastName);
      formData.set("email", draft.email);
      formData.set("mobile", draft.mobile);
      formData.set("alternateMobile", draft.alternateMobile);
      formData.set("programmeId", draft.programmeId);
      formData.set("admissionProgramOfferingId", draft.admissionProgramOfferingId);
      formData.set("collegeName", draft.collegeName);
      formData.set("collegeDegree", draft.collegeDegree);
      const result = await updateLeadDetailsAction(formData);
      if (!result.ok) {
        setFormError(result.message);
        if (result.fieldErrors) {
          setFieldErrors({
            firstName: result.fieldErrors.firstName,
            lastName: result.fieldErrors.lastName,
            email: result.fieldErrors.email,
            mobile: result.fieldErrors.mobile,
            alternateMobile: result.fieldErrors.alternateMobile,
            programmeId: result.fieldErrors.programmeId,
            admissionProgramOfferingId: result.fieldErrors.admissionProgramOfferingId,
            collegeName: result.fieldErrors.collegeName,
            collegeDegree: result.fieldErrors.collegeDegree,
          });
        }
        return;
      }
      onSaved(result);
      onClose();
    } catch {
      setFormError("Unable to save lead details. Try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <AdmissionsModal
      open={open}
      onClose={() => {
        if (!saving) onClose();
      }}
      title="Edit Lead"
      description={`${leadEditNameLabel(lead)} · ${lead.lead_number}`}
      size="lg"
      footer={
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button
            type="button"
            onClick={() => void handleSave()}
            loading={saving}
            loadingLabel="Saving…"
            disabled={saving || cataloguesLoading}
          >
            Save
          </Button>
        </div>
      }
    >
      {cataloguesLoading ? (
        <IssmLoader variant="section" label="Loading lead details…" />
      ) : (
        <div className="space-y-4">
          {formError ? (
            <AdmissionsErrorState title="Could not save lead details" description={formError} />
          ) : null}
          <div className="grid gap-3 sm:grid-cols-2">
            <AdmissionsField label="Name" error={fieldErrors.firstName} required>
              <Input
                value={draft.firstName}
                onChange={(event) => updateField("firstName", event.target.value)}
                autoComplete="given-name"
              />
            </AdmissionsField>
            <AdmissionsField label="Last name" error={fieldErrors.lastName}>
              <Input
                value={draft.lastName}
                onChange={(event) => updateField("lastName", event.target.value)}
                autoComplete="family-name"
              />
            </AdmissionsField>
            <AdmissionsField label="Email" error={fieldErrors.email}>
              <Input
                value={draft.email}
                onChange={(event) => updateField("email", event.target.value)}
                inputMode="email"
                autoComplete="email"
              />
            </AdmissionsField>
            <AdmissionsField label="Mobile" error={fieldErrors.mobile} required>
              <Input
                value={draft.mobile}
                onChange={(event) => updateField("mobile", event.target.value)}
                inputMode="tel"
                autoComplete="tel"
              />
            </AdmissionsField>
            <AdmissionsField label="Alternate mobile" error={fieldErrors.alternateMobile}>
              <Input
                value={draft.alternateMobile}
                onChange={(event) => updateField("alternateMobile", event.target.value)}
                inputMode="tel"
              />
            </AdmissionsField>
            <AdmissionsField label="Programme" error={fieldErrors.programmeId}>
              <select
                className={admissionsControlClassName}
                value={draft.programmeId}
                onChange={(event) => updateField("programmeId", event.target.value)}
              >
                <option value="">Undecided</option>
                {programmes.map((programme) => (
                  <option key={programme.id} value={programme.id}>
                    {programme.code} — {programme.name}
                  </option>
                ))}
              </select>
            </AdmissionsField>
            <AdmissionsField label="Offering" error={fieldErrors.admissionProgramOfferingId}>
              <select
                className={admissionsControlClassName}
                value={draft.admissionProgramOfferingId}
                onChange={(event) => updateField("admissionProgramOfferingId", event.target.value)}
              >
                <option value="">No offering</option>
                {offeringsForProgramme.map((offering) => (
                  <option key={offering.id} value={offering.id}>
                    {offering.label}
                  </option>
                ))}
              </select>
            </AdmissionsField>
            <AdmissionsField label="College name" error={fieldErrors.collegeName}>
              <Input
                value={draft.collegeName}
                onChange={(event) => updateField("collegeName", event.target.value)}
              />
            </AdmissionsField>
            <AdmissionsField label="College degree" error={fieldErrors.collegeDegree}>
              <Input
                value={draft.collegeDegree}
                onChange={(event) => updateField("collegeDegree", event.target.value)}
              />
            </AdmissionsField>
          </div>
        </div>
      )}
    </AdmissionsModal>
  );
}
