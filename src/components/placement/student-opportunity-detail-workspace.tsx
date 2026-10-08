"use client";

import Link from "next/link";
import { Briefcase, CalendarDays, MapPin } from "lucide-react";
import { useState, useTransition } from "react";
import {
  PlacementDriveStatusBadge,
  PlacementRegistrationStatusBadge,
  PlacementStatusBadge,
} from "@/components/placement/placement-status-badge";
import { ViewPlacementJdPdfButton } from "@/components/placement/view-jd-pdf-button";
import {
  StudentConfirmDialog,
  StudentJourneyNav,
  StudentMetaList,
  StudentPaletteScope,
  StudentSurface,
  formatStudentDateTime,
} from "@/components/placement/student-journey";
import { placementReadableLabel } from "@/lib/placement/display-label";
import { PLACEMENTS_MY_DRIVES } from "@/lib/placement/paths";
import { Button } from "@/components/ui/button";
import {
  applyCompanyFormPlacementDriveAction,
  respondToPlacementDriveAction,
} from "@/server/actions/placement";
import type { StudentOpportunityDetail } from "@/server/services/placement/registrations";
import {
  PLACEMENT_APPLICATION_METHOD_LABELS,
  PLACEMENT_EMPLOYMENT_TYPE_LABELS,
  PLACEMENT_WORK_MODE_LABELS,
  type PlacementEmploymentType,
  type PlacementWorkMode,
} from "@/types/placement";

function packageLabel(detail: StudentOpportunityDetail) {
  if (detail.ctc_min == null && detail.ctc_max == null) return null;
  const currency = detail.ctc_currency || "INR";
  if (detail.ctc_min != null && detail.ctc_max != null) {
    return `${currency} ${detail.ctc_min} – ${detail.ctc_max}`;
  }
  if (detail.ctc_min != null) return `${currency} ${detail.ctc_min}+`;
  return `${currency} up to ${detail.ctc_max}`;
}

export function StudentOpportunityDetailWorkspace({
  detail,
  loadError,
}: {
  detail: StudentOpportunityDetail | null;
  loadError?: string;
}) {
  const [openedAt, setOpenedAt] = useState(detail?.company_form_opened_at ?? null);
  const [responseStatus, setResponseStatus] = useState(detail?.existing_response ?? null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<"REGISTERED" | "NOT_INTERESTED" | "COMPANY" | null>(null);
  const [pending, startTransition] = useTransition();

  if (loadError || !detail) {
    return (
      <StudentPaletteScope className="space-y-4">
        <StudentJourneyNav current="my-drives" />
        <StudentSurface>
          <h2 className="text-sm font-semibold text-[var(--issm-navy)]">Opportunity unavailable</h2>
          <p className="mt-1 text-sm text-[var(--issm-danger)]">
            {loadError ?? "This opportunity could not be loaded."}
          </p>
          <Button asChild size="sm" variant="outline" className="mt-3">
            <Link href={PLACEMENTS_MY_DRIVES}>Back to opportunities</Link>
          </Button>
        </StudentSurface>
      </StudentPaletteScope>
    );
  }

  const responded = Boolean(responseStatus);
  const isCompanyForm = detail.application_method === "COMPANY_FORM";
  const packageValue = packageLabel(detail);

  function submitIssm(response: "REGISTERED" | "NOT_INTERESTED") {
    if (!detail) return;
    const opportunity = detail;
    setConfirm(null);
    startTransition(async () => {
      const formData = new FormData();
      formData.set("driveId", opportunity.drive_id);
      formData.set("response", response);
      const result = await respondToPlacementDriveAction(formData);
      if (!result.ok) {
        setNotice(result.message);
        return;
      }
      setResponseStatus(response);
      setNotice(result.message);
    });
  }

  function submitCompanyForm() {
    if (!detail) return;
    const opportunity = detail;
    setConfirm(null);
    startTransition(async () => {
      const formData = new FormData();
      formData.set("driveId", opportunity.drive_id);
      const result = await applyCompanyFormPlacementDriveAction(formData);
      if (!result.ok || !result.companyApplicationUrl) {
        setNotice(result.message);
        return;
      }
      if (result.companyFormOpenedAt) setOpenedAt(result.companyFormOpenedAt);
      setResponseStatus("REGISTERED");
      setNotice("Company form opened. Complete the application on the company site.");
      window.open(result.companyApplicationUrl, "_blank", "noopener,noreferrer");
    });
  }

  return (
    <StudentPaletteScope className="space-y-4">
      <StudentJourneyNav current="my-drives" />
      <div>
        <Link href={PLACEMENTS_MY_DRIVES} className="text-sm text-[var(--issm-muted)] underline">
          Back to opportunities
        </Link>
      </div>

      <StudentSurface className="overflow-hidden p-0">
        <div className="border-b border-[var(--student-border)] bg-[var(--student-blue-soft)]/50 px-5 py-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0">
              <p className="text-[11px] font-medium uppercase tracking-wide text-[var(--student-muted)]">
                Job opportunity
              </p>
              <h1 className="mt-1 text-xl font-semibold tracking-tight text-[var(--student-navy)]">
                {placementReadableLabel(detail.company_name || detail.title)}
              </h1>
              {detail.job_role ? (
                <p className="mt-1 text-base font-medium text-[var(--student-blue)]">
                  {placementReadableLabel(detail.job_role)}
                </p>
              ) : null}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {detail.is_eligible ? (
                <PlacementStatusBadge label="Eligible" tone="success" />
              ) : null}
              <PlacementDriveStatusBadge status={detail.status} />
              {responseStatus === "REGISTERED" ? (
                <PlacementStatusBadge
                  label={isCompanyForm && openedAt ? "Company Form Opened" : "Applied"}
                  tone="success"
                />
              ) : responseStatus ? (
                <PlacementRegistrationStatusBadge status={responseStatus} />
              ) : null}
            </div>
          </div>
        </div>

        <div className="space-y-5 px-5 py-5">
          <StudentMetaList
            items={[
              { label: "Location", value: detail.job_location || "—", icon: MapPin },
              {
                label: "Work mode",
                value:
                  detail.work_mode && detail.work_mode in PLACEMENT_WORK_MODE_LABELS
                    ? PLACEMENT_WORK_MODE_LABELS[detail.work_mode as PlacementWorkMode]
                    : detail.work_mode || "—",
                icon: Briefcase,
              },
              ...(packageValue
                ? [{ label: "Package", value: packageValue, icon: Briefcase }]
                : []),
              {
                label: "Employment type",
                value:
                  detail.employment_type &&
                  detail.employment_type in PLACEMENT_EMPLOYMENT_TYPE_LABELS
                    ? PLACEMENT_EMPLOYMENT_TYPE_LABELS[
                        detail.employment_type as PlacementEmploymentType
                      ]
                    : detail.employment_type || "—",
                icon: Briefcase,
              },
              {
                label: "Deadline",
                value: formatStudentDateTime(detail.registration_deadline),
                icon: CalendarDays,
              },
              {
                label: "Drive date",
                value: formatStudentDateTime(detail.drive_start_at),
                icon: CalendarDays,
              },
            ]}
          />

          <section className="space-y-2 border-t border-[var(--student-border)] pt-4">
            <h2 className="text-sm font-semibold text-[var(--student-navy)]">Job Description</h2>
            {detail.jd_source === "PDF" ? (
              <ViewPlacementJdPdfButton driveId={detail.drive_id} mode="student" />
            ) : detail.job_description ? (
              <p className="whitespace-pre-line text-sm leading-relaxed text-[var(--student-navy)]">
                {detail.job_description}
              </p>
            ) : (
              <p className="text-sm text-[var(--student-muted)]">No job description provided.</p>
            )}
          </section>

          <section className="space-y-3 rounded-[14px] border border-[var(--student-border)] bg-[var(--student-page)] px-4 py-4">
            <div>
              <h2 className="text-sm font-semibold text-[var(--student-navy)]">Application</h2>
              <p className="mt-0.5 text-xs text-[var(--student-muted)]">
                {isCompanyForm
                  ? "Apply on the company form"
                  : PLACEMENT_APPLICATION_METHOD_LABELS[detail.application_method]}
              </p>
            </div>
            {!responded ? (
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  disabled={pending}
                  onClick={() => setConfirm(isCompanyForm ? "COMPANY" : "REGISTERED")}
                >
                  Apply
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={pending}
                  onClick={() => setConfirm("NOT_INTERESTED")}
                >
                  Not interested
                </Button>
              </div>
            ) : isCompanyForm && responseStatus === "REGISTERED" ? (
              <div className="flex flex-wrap items-center gap-2">
                {openedAt ? (
                  <PlacementStatusBadge label="Company Form Opened" tone="success" />
                ) : (
                  <PlacementStatusBadge label="Applied" tone="success" />
                )}
                <Button type="button" size="sm" disabled={pending} onClick={submitCompanyForm}>
                  Open Company Form Again
                </Button>
              </div>
            ) : responseStatus === "REGISTERED" ? (
              <PlacementStatusBadge label="Applied" tone="success" />
            ) : null}

            {notice ? <p className="text-sm text-[var(--student-navy)]">{notice}</p> : null}
          </section>
        </div>
      </StudentSurface>

      <StudentConfirmDialog
        open={confirm === "REGISTERED"}
        title="Apply for this opportunity?"
        description="Submit your ISSM application."
        confirmLabel="Apply"
        pending={pending}
        onClose={() => setConfirm(null)}
        onConfirm={() => submitIssm("REGISTERED")}
      />
      <StudentConfirmDialog
        open={confirm === "NOT_INTERESTED"}
        title="Mark as not interested?"
        description="Not interested."
        confirmLabel="Not interested"
        pending={pending}
        onClose={() => setConfirm(null)}
        onConfirm={() => submitIssm("NOT_INTERESTED")}
      />
      <StudentConfirmDialog
        open={confirm === "COMPANY"}
        title="Continue to company application?"
        description="ISSM will record your application intent, then open the company form."
        confirmLabel="Continue to Company Application"
        pending={pending}
        onClose={() => setConfirm(null)}
        onConfirm={submitCompanyForm}
      />
    </StudentPaletteScope>
  );
}
