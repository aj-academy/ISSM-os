"use client";
import { useActionResultToast } from "@/components/feedback/use-action-result-toast";

import { useActionState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { AdmissionsSectionCard } from "@/components/admissions/ui";
import {
  upsertOfferingUniversityAction,
  type AdmissionsAwardingUniversityActionResult,
} from "@/server/actions/admissions-awarding-universities";
import type {
  AdmissionAwardingUniversity,
  AdmissionProgramOfferingListItem,
  AdmissionProgramOfferingUniversity,
} from "@/types/admissions";

export function OfferingUniversitiesSetupPanel({
  offerings,
  selectedOfferingId,
  universities,
  mappings,
  institutionId,
}: {
  offerings: AdmissionProgramOfferingListItem[];
  selectedOfferingId: string;
  universities: AdmissionAwardingUniversity[];
  mappings: AdmissionProgramOfferingUniversity[];
  institutionId: string;
}) {
  const router = useRouter();
  const [result, action, pending] = useActionState(
    async (_prev: AdmissionsAwardingUniversityActionResult | null, formData: FormData) => {
      const next = await upsertOfferingUniversityAction(formData);
      if (next.ok) router.refresh();
      return next;
    },
    null,
  );
  useActionResultToast(result);

  const activeUniversities = universities.filter((row) => row.status === "ACTIVE");
  const mappedIds = new Set(mappings.map((row) => row.awarding_university_id));

  return (
    <AdmissionsSectionCard
      title="Offering awarding universities"
      description="Awarding universities mapped to the selected offering."
    >
      <div className="space-y-4">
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

        {!selectedOfferingId ? (
          <p className="text-sm text-[var(--issm-muted)]">
            Select a programme offering to assign awarding universities.
          </p>
        ) : (
          <>
            <form data-issm-confirm="save" action={action} className="grid gap-3 md:grid-cols-3">
              <input type="hidden" name="institutionId" value={institutionId} />
              <input
                type="hidden"
                name="admissionProgramOfferingId"
                value={selectedOfferingId}
              />
              <input type="hidden" name="status" value="ACTIVE" />
              <label className="text-xs font-semibold uppercase md:col-span-2">
                Awarding University
                <select
                  name="awardingUniversityId"
                  required
                  className="mt-1 h-10 w-full rounded border border-[var(--issm-border)] bg-white px-3 text-sm"
                  defaultValue=""
                >
                  <option value="" disabled>
                    Select university
                  </option>
                  {activeUniversities.map((row) => (
                    <option key={row.id} value={row.id}>
                      {row.name} ({row.code})
                      {mappedIds.has(row.id) ? " · already mapped" : ""}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-xs font-semibold uppercase">
                Seat capacity (optional)
                <input
                  name="seatCapacity"
                  type="number"
                  min={1}
                  className="mt-1 h-10 w-full rounded border border-[var(--issm-border)] bg-white px-3 text-sm"
                  placeholder="Unlimited"
                />
              </label>
              {result && !result.ok ? (
                <p className="md:col-span-3 text-sm text-red-700" role="alert">
                  {result.message}
                </p>
              ) : null}
              {result?.ok ? (
                <p className="md:col-span-3 text-sm text-emerald-700" role="status">
                  {result.message}
                </p>
              ) : null}
              <div className="md:col-span-3">
                <Button type="submit" disabled={pending || activeUniversities.length === 0} loading={pending} loadingLabel="Saving…">
                  Save offering mapping
                </Button>
              </div>
            </form>

            {mappings.length === 0 ? (
              <p className="text-sm text-amber-800">
                No awarding universities mapped. Application creation will show a configuration
                error until at least one ACTIVE university is assigned.
              </p>
            ) : (
              <ul className="divide-y divide-[var(--issm-border)] rounded border border-[var(--issm-border)]">
                {mappings.map((row) => (
                  <li
                    key={row.id}
                    className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm"
                  >
                    <div>
                      <p className="m-0 font-medium">
                        {row.university_name ?? "University"}
                      </p>
                      <p className="m-0 text-xs text-[var(--issm-muted)]">
                        {row.university_code ?? "—"} · {row.status} · capacity{" "}
                        {row.seat_capacity ?? "unlimited"}
                      </p>
                    </div>
                    <form data-issm-confirm="save" action={action} className="flex items-center gap-2">
                      <input type="hidden" name="institutionId" value={institutionId} />
                      <input
                        type="hidden"
                        name="admissionProgramOfferingId"
                        value={selectedOfferingId}
                      />
                      <input
                        type="hidden"
                        name="awardingUniversityId"
                        value={row.awarding_university_id}
                      />
                      {row.seat_capacity != null ? (
                        <input type="hidden" name="seatCapacity" value={String(row.seat_capacity)} />
                      ) : null}
                      <input
                        type="hidden"
                        name="status"
                        value={row.status === "ACTIVE" ? "INACTIVE" : "ACTIVE"}
                      />
                      <Button type="submit" size="sm" variant="outline" disabled={pending}>
                        {row.status === "ACTIVE" ? "Deactivate" : "Activate"}
                      </Button>
                    </form>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>
    </AdmissionsSectionCard>
  );
}
