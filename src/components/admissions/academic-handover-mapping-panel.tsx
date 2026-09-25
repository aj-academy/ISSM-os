"use client";

import { useActionState, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  upsertOfferingAcademicMappingAction,
  type AdmissionsStudentHandoverActionResult,
} from "@/server/actions/admissions-student-handover";
import type {
  AdmissionOfferingAcademicMapping,
  AdmissionProgramOfferingListItem,
} from "@/types/admissions";

type AcademicOption = { id: string; label: string };

export function AcademicHandoverMappingPanel({
  offerings,
  selectedOfferingId,
  mapping,
  batches,
  semesters,
  sections,
  institutionId,
}: {
  offerings: AdmissionProgramOfferingListItem[];
  selectedOfferingId: string;
  mapping: AdmissionOfferingAcademicMapping | null;
  batches: AcademicOption[];
  semesters: AcademicOption[];
  sections: AcademicOption[];
  institutionId: string;
}) {
  const router = useRouter();
  const selectedOffering =
    offerings.find((row) => row.id === selectedOfferingId) ?? offerings[0] ?? null;
  const programmeId = selectedOffering?.programme_id ?? "";

  const [batchId, setBatchId] = useState(mapping?.batch_id ?? "");
  const [semesterId, setSemesterId] = useState(mapping?.semester_id ?? "");
  const [sectionId, setSectionId] = useState(mapping?.section_id ?? "");

  useEffect(() => {
    setBatchId(mapping?.batch_id ?? "");
    setSemesterId(mapping?.semester_id ?? "");
    setSectionId(mapping?.section_id ?? "");
  }, [mapping?.id, mapping?.batch_id, mapping?.semester_id, mapping?.section_id, selectedOfferingId]);

  const filteredSections = useMemo(() => {
    if (!batchId || !semesterId) return sections;
    return sections;
  }, [batchId, semesterId, sections]);

  const [result, action, pending] = useActionState(
    async (_prev: AdmissionsStudentHandoverActionResult | null, formData: FormData) => {
      const next = await upsertOfferingAcademicMappingAction(formData);
      if (next.ok) router.refresh();
      return next;
    },
    null,
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle>Academic handover mapping</CardTitle>
        <CardDescription>
          Map each admission programme offering to an Academics batch, semester, and section.
          Intake is not an academic batch — this mapping is required before student handover.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <label className="block text-xs font-semibold uppercase">
          Programme offering
          <select
            className="mt-1 h-10 w-full rounded border border-[var(--issm-border)] bg-white px-3 text-sm"
            value={selectedOfferingId}
            onChange={(event) => {
              const url = new URL(window.location.href);
              url.searchParams.set("offeringId", event.target.value);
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

        {selectedOfferingId && programmeId ? (
          <form action={action} className="grid gap-3 md:grid-cols-2">
            <input type="hidden" name="institutionId" value={institutionId} />
            <input
              type="hidden"
              name="admissionProgramOfferingId"
              value={selectedOfferingId}
            />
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
                {new Date(mapping.updated_at).toLocaleString()}
              </p>
            ) : (
              <p className="md:col-span-2 text-xs text-[var(--issm-muted)]">
                No ACTIVE mapping for this offering yet.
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
              <Button type="submit" disabled={pending || !batchId || !semesterId || !sectionId}>
                {pending ? "Saving…" : "Save academic mapping"}
              </Button>
            </div>
          </form>
        ) : (
          <p className="text-sm text-[var(--issm-muted)]">
            Select a programme offering to configure its Academics placement.
          </p>
        )}
      </CardContent>
    </Card>
  );
}
