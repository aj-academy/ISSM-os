"use client";
import { formatDisplayDateTime } from "@/lib/datetime/display-format";
import { useActionResultToast } from "@/components/feedback/use-action-result-toast";

import { useActionState, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  AdmissionsSectionCard,
} from "@/components/admissions/ui";
import {
  loadMappingCampusAction,
  upsertOfferingAcademicMappingAction,
  type AdmissionsStudentHandoverActionResult,
} from "@/server/actions/admissions-student-handover";
import type {
  AdmissionOfferingAcademicMapping,
  AdmissionProgramOfferingListItem,
} from "@/types/admissions";

type AcademicOption = { id: string; label: string };

function MappingForm({
  selectedOfferingId,
  awardingUniversityId,
  programmeId,
  mapping,
  batches,
  semesters,
  sections,
  institutionId,
}: {
  selectedOfferingId: string;
  awardingUniversityId: string;
  programmeId: string;
  mapping: AdmissionOfferingAcademicMapping | null;
  batches: AcademicOption[];
  semesters: AcademicOption[];
  sections: AcademicOption[];
  institutionId: string;
}) {
  const router = useRouter();
  const [batchId, setBatchId] = useState(mapping?.batch_id ?? "");
  const [semesterId, setSemesterId] = useState(mapping?.semester_id ?? "");
  const [sectionId, setSectionId] = useState(mapping?.section_id ?? "");

  const filteredSections = useMemo(() => sections, [sections]);

  const [result, action, pending] = useActionState(
    async (_prev: AdmissionsStudentHandoverActionResult | null, formData: FormData) => {
      const next = await upsertOfferingAcademicMappingAction(formData);
      if (next.ok) router.refresh();
      return next;
    },
    null,
  );
  useActionResultToast(result);

  return (
    <form data-issm-confirm="save" action={action} className="grid gap-3 md:grid-cols-2">
      <input type="hidden" name="institutionId" value={institutionId} />
      <input type="hidden" name="admissionProgramOfferingId" value={selectedOfferingId} />
      <input type="hidden" name="awardingUniversityId" value={awardingUniversityId} />
      <input type="hidden" name="programmeId" value={programmeId} />
      <input type="hidden" name="status" value="ACTIVE" />

      <label className="text-xs font-semibold uppercase">
        Batch
        <select
          name="batchId"
          required
          className="mt-1 h-10 w-full rounded border border-[var(--issm-border)] bg-white px-3 text-sm"
          value={batchId}
          onChange={(event) => {
            setBatchId(event.target.value);
            setSectionId("");
            const url = new URL(window.location.href);
            url.searchParams.set("batchId", event.target.value);
            url.searchParams.delete("sectionId");
            router.push(`${url.pathname}?${url.searchParams.toString()}`);
          }}
        >
          <option value="">Select batch</option>
          {batches.map((row) => (
            <option key={row.id} value={row.id}>
              {row.label}
            </option>
          ))}
        </select>
      </label>

      <label className="text-xs font-semibold uppercase">
        Semester
        <select
          name="semesterId"
          required
          className="mt-1 h-10 w-full rounded border border-[var(--issm-border)] bg-white px-3 text-sm"
          value={semesterId}
          onChange={(event) => {
            setSemesterId(event.target.value);
            setSectionId("");
            const url = new URL(window.location.href);
            url.searchParams.set("semesterId", event.target.value);
            url.searchParams.delete("sectionId");
            router.push(`${url.pathname}?${url.searchParams.toString()}`);
          }}
        >
          <option value="">Select semester</option>
          {semesters.map((row) => (
            <option key={row.id} value={row.id}>
              {row.label}
            </option>
          ))}
        </select>
      </label>

      <label className="text-xs font-semibold uppercase md:col-span-2">
        Section
        <select
          name="sectionId"
          required
          className="mt-1 h-10 w-full rounded border border-[var(--issm-border)] bg-white px-3 text-sm"
          value={sectionId}
          onChange={(event) => setSectionId(event.target.value)}
        >
          <option value="">Select section</option>
          {filteredSections.map((row) => (
            <option key={row.id} value={row.id}>
              {row.label}
            </option>
          ))}
        </select>
      </label>

      {mapping ? (
        <p className="md:col-span-2 text-xs text-[var(--issm-muted)]">
          Active mapping {mapping.id.slice(0, 8)}… · updated{" "}
          {formatDisplayDateTime(mapping.updated_at)}
        </p>
      ) : (
        <p className="md:col-span-2 text-xs text-[var(--issm-muted)]">
          No ACTIVE mapping for this offering and awarding university yet.
        </p>
      )}

      {result && !result.ok ? (
        <p className="md:col-span-2 text-sm text-red-700" role="alert">
          {result.message}
        </p>
      ) : null}
      {result?.ok ? (
        <p className="md:col-span-2 text-sm text-emerald-700" role="status">
          {result.message}
        </p>
      ) : null}

      <div className="md:col-span-2">
        <Button
          type="submit"
          disabled={pending || !batchId || !semesterId || !sectionId || !awardingUniversityId}
         loading={pending} loadingLabel="Saving…">
          Save academic mapping
        </Button>
      </div>
    </form>
  );
}

export function AcademicHandoverMappingPanel({
  offerings,
  selectedOfferingId,
  selectedAwardingUniversityId,
  offeringUniversities,
  mapping,
  batches,
  semesters,
  sections,
  institutionId,
}: {
  offerings: AdmissionProgramOfferingListItem[];
  selectedOfferingId: string;
  selectedAwardingUniversityId: string;
  offeringUniversities: AcademicOption[];
  mapping: AdmissionOfferingAcademicMapping | null;
  batches: AcademicOption[];
  semesters: AcademicOption[];
  sections: AcademicOption[];
  institutionId: string;
}) {
  const router = useRouter();
  const [campusName, setCampusName] = useState("");
  const selectedOffering =
    offerings.find((row) => row.id === selectedOfferingId) ?? offerings[0] ?? null;
  const programmeId = selectedOffering?.programme_id ?? "";
  const formKey = `${selectedOfferingId}:${selectedAwardingUniversityId}:${mapping?.id ?? "new"}:${mapping?.updated_at ?? "0"}`;

  useEffect(() => {
    let cancelled = false;
    void loadMappingCampusAction().then((result) => {
      if (!cancelled && result.ok) setCampusName(result.name);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <AdmissionsSectionCard title="Academic handover mapping" description="Map offering + university to Academics batch, semester, and section.">
          <div className="space-y-4">
        <label className="block text-xs font-semibold uppercase">
          Campus
          <input
            readOnly
            aria-readonly="true"
            data-campus-readonly="true"
            className="mt-1 h-10 w-full rounded border border-[var(--issm-border)] bg-[var(--issm-bg)] px-3 text-sm font-semibold"
            value={campusName}
          />
        </label>
        <label className="block text-xs font-semibold uppercase">
          Programme offering
          <select
            className="mt-1 h-10 w-full rounded border border-[var(--issm-border)] bg-white px-3 text-sm"
            value={selectedOfferingId}
            onChange={(event) => {
              const url = new URL(window.location.href);
              url.searchParams.set("offeringId", event.target.value);
              url.searchParams.delete("awardingUniversityId");
              router.push(`${url.pathname}?${url.searchParams.toString()}`);
            }}
          >
            <option value="">Select offering</option>
            {offerings.map((offering) => (
              <option key={offering.id} value={offering.id}>
                {offering.programme_code} — {offering.programme_name}
              </option>
            ))}
          </select>
        </label>

        <label className="block text-xs font-semibold uppercase">
          Awarding University
          <select
            className="mt-1 h-10 w-full rounded border border-[var(--issm-border)] bg-white px-3 text-sm"
            value={selectedAwardingUniversityId}
            onChange={(event) => {
              const url = new URL(window.location.href);
              url.searchParams.set("awardingUniversityId", event.target.value);
              router.push(`${url.pathname}?${url.searchParams.toString()}`);
            }}
            disabled={offeringUniversities.length === 0}
          >
            <option value="">
              {offeringUniversities.length === 0
                ? "Map universities to this offering first"
                : "Select awarding university"}
            </option>
            {offeringUniversities.map((university) => (
              <option key={university.id} value={university.id}>
                {university.label}
              </option>
            ))}
          </select>
        </label>

        {selectedOfferingId && programmeId && selectedAwardingUniversityId ? (
          <MappingForm
            key={formKey}
            selectedOfferingId={selectedOfferingId}
            awardingUniversityId={selectedAwardingUniversityId}
            programmeId={programmeId}
            mapping={mapping}
            batches={batches}
            semesters={semesters}
            sections={sections}
            institutionId={institutionId}
          />
        ) : (
          <p className="text-sm text-[var(--issm-muted)]">
            Select a programme offering and awarding university to configure Academics placement.
          </p>
        )}
          </div>
      </AdmissionsSectionCard>
  );
}
