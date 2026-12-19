"use client";
import { useActionResultToast } from "@/components/feedback/use-action-result-toast";
import { useGuardedMutation } from "@/components/feedback/use-guarded-mutation";

import { useActionState, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  AdmissionsSectionCard,
} from "@/components/admissions/ui";
import { Input } from "@/components/ui/input";
import {
  createInterviewCriterionAction,
  createInterviewRoundAction,
  setInterviewCriterionStatusAction,
  setInterviewRoundStatusAction,
  type AdmissionsInterviewActionResult,
} from "@/server/actions/admissions-interviews";
import {
  ADMISSION_INTERVIEW_TYPES,
  ADMISSION_INTERVIEW_TYPE_LABELS,
  type AdmissionInterviewCriterion,
  type AdmissionInterviewRound,
  type AdmissionProgramOfferingListItem,
} from "@/types/admissions";

export function InterviewSetupPanel({
  rounds,
  criteria,
  offerings,
  selectedOfferingId,
  institutionId,
}: {
  rounds: AdmissionInterviewRound[];
  criteria: AdmissionInterviewCriterion[];
  offerings: AdmissionProgramOfferingListItem[];
  selectedOfferingId: string;
  institutionId: string;
}) {
  const router = useRouter();
  const { report } = useGuardedMutation();
  const [selectedRoundId, setSelectedRoundId] = useState(
    rounds.find((round) => round.status === "ACTIVE")?.id ?? rounds[0]?.id ?? "",
  );

  const [roundResult, roundAction, roundPending] = useActionState(
    async (_prev: AdmissionsInterviewActionResult | null, formData: FormData) => {
      const result = await createInterviewRoundAction(formData);
      if (result.ok) router.refresh();
      return result;
    },
    null,
  );
  useActionResultToast(roundResult);

  const [criterionResult, criterionAction, criterionPending] = useActionState(
    async (_prev: AdmissionsInterviewActionResult | null, formData: FormData) => {
      const result = await createInterviewCriterionAction(formData);
      if (result.ok) router.refresh();
      return result;
    },
    null,
  );
  useActionResultToast(criterionResult);

  const effectiveRoundId =
    selectedRoundId && rounds.some((round) => round.id === selectedRoundId)
      ? selectedRoundId
      : (rounds[0]?.id ?? "");
  const roundCriteria = criteria.filter(
    (row) => row.interview_round_id === effectiveRoundId,
  );

  return (
    <div className="space-y-6">
      <AdmissionsSectionCard title="Interview rounds" description="Offering-level interview rounds and scoring criteria.">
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

          {selectedOfferingId ? (
            <form data-issm-confirm="save" action={roundAction} className="grid gap-3 md:grid-cols-2">
              <input type="hidden" name="institutionId" value={institutionId} />
              <input
                type="hidden"
                name="admissionProgramOfferingId"
                value={selectedOfferingId}
              />
              <label className="text-xs font-semibold uppercase">
                Code
                <Input name="code" required className="mt-1" />
              </label>
              <label className="text-xs font-semibold uppercase">
                Name
                <Input name="name" required className="mt-1" />
              </label>
              <label className="text-xs font-semibold uppercase">
                Round order
                <Input name="roundOrder" type="number" min={1} max={20} defaultValue={1} className="mt-1" />
              </label>
              <label className="text-xs font-semibold uppercase">
                Interview type
                <select
                  name="interviewType"
                  required
                  defaultValue="PERSONAL"
                  className="mt-1 h-10 w-full rounded border border-[var(--issm-border)] bg-white px-3 text-sm"
                >
                  {ADMISSION_INTERVIEW_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {ADMISSION_INTERVIEW_TYPE_LABELS[type]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-xs font-semibold uppercase">
                Duration (minutes)
                <Input
                  name="durationMinutes"
                  type="number"
                  min={5}
                  max={480}
                  defaultValue={30}
                  className="mt-1"
                />
              </label>
              <label className="text-xs font-semibold uppercase">
                Minimum panel size
                <Input
                  name="minimumPanelSize"
                  type="number"
                  min={1}
                  max={10}
                  defaultValue={1}
                  className="mt-1"
                />
              </label>
              <label className="text-xs font-semibold uppercase">
                Maximum attempts
                <Input
                  name="maximumAttempts"
                  type="number"
                  min={1}
                  max={10}
                  defaultValue={2}
                  className="mt-1"
                />
              </label>
              <label className="text-xs font-semibold uppercase">
                Minimum recommended score
                <Input name="minimumRecommendedScore" type="number" min={0} className="mt-1" />
              </label>
              <label className="flex items-center gap-2 text-sm md:col-span-2">
                <input type="hidden" name="isRequired" value="false" />
                <input type="checkbox" name="isRequired" defaultChecked value="true" />
                Required round
              </label>
              <label className="text-xs font-semibold uppercase md:col-span-2">
                Instructions
                <textarea
                  name="instructions"
                  rows={2}
                  className="mt-1 w-full rounded border border-[var(--issm-border)] bg-white px-2 py-1 text-sm"
                />
              </label>
              {roundResult && !roundResult.ok ? (
                <p className="text-sm text-red-700 md:col-span-2" role="alert">
                  {roundResult.message}
                </p>
              ) : null}
              <div className="md:col-span-2">
                <Button type="submit" disabled={roundPending} loading={roundPending} loadingLabel="Saving…">
                  Add interview round
                </Button>
              </div>
            </form>
          ) : null}

          <ul className="divide-y divide-[var(--issm-border)] border border-[var(--issm-border)]">
            {rounds.map((round) => (
              <li
                key={round.id}
                className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm"
              >
                <button
                  type="button"
                  className="text-left"
                  onClick={() => setSelectedRoundId(round.id)}
                >
                  <p className="font-semibold">
                    {round.round_order}. {round.name}{" "}
                    <span className="font-mono text-xs text-[var(--issm-muted)]">
                      {round.code}
                    </span>
                  </p>
                  <p className="text-xs text-[var(--issm-muted)]">
                    {ADMISSION_INTERVIEW_TYPE_LABELS[round.interview_type]} ·{" "}
                    {round.is_required ? "Required" : "Optional"} · {round.duration_minutes}{" "}
                    min · criteria total {round.criteria_total ?? 0} · {round.status}
                    {effectiveRoundId === round.id ? " · selected" : ""}
                  </p>
                </button>
                <form data-issm-confirm="delete"
                  action={async (formData) => {
                    report(await setInterviewRoundStatusAction(formData));
                    router.refresh();
                  }}
                >
                  <input type="hidden" name="institutionId" value={institutionId} />
                  <input type="hidden" name="id" value={round.id} />
                  <input
                    type="hidden"
                    name="status"
                    value={round.status === "ACTIVE" ? "INACTIVE" : "ACTIVE"}
                  />
                  <Button type="submit" variant="outline">
                    {round.status === "ACTIVE" ? "Deactivate" : "Activate"}
                  </Button>
                </form>
              </li>
            ))}
            {rounds.length === 0 ? (
              <li className="p-3 text-sm text-[var(--issm-muted)]">
                No interview rounds for this offering.
              </li>
            ) : null}
          </ul>
          </div>
      </AdmissionsSectionCard>

      <AdmissionsSectionCard title="Interview criteria" description="Criteria for the selected round.">
          <div className="space-y-4">
          <label className="block text-xs font-semibold uppercase">
            Round
            <select
              className="mt-1 h-10 w-full rounded border border-[var(--issm-border)] bg-white px-3 text-sm"
              value={effectiveRoundId}
              onChange={(event) => setSelectedRoundId(event.target.value)}
            >
              <option value="">Select round</option>
              {rounds.map((round) => (
                <option key={round.id} value={round.id}>
                  {round.round_order}. {round.name}
                </option>
              ))}
            </select>
          </label>

          {effectiveRoundId ? (
            <form data-issm-confirm="save" action={criterionAction} className="grid gap-3 md:grid-cols-2">
              <input type="hidden" name="institutionId" value={institutionId} />
              <input type="hidden" name="interviewRoundId" value={effectiveRoundId} />
              <label className="text-xs font-semibold uppercase">
                Code
                <Input name="code" required className="mt-1" />
              </label>
              <label className="text-xs font-semibold uppercase">
                Name
                <Input name="name" required className="mt-1" />
              </label>
              <label className="text-xs font-semibold uppercase">
                Maximum score
                <Input
                  name="maximumScore"
                  type="number"
                  min={0.01}
                  step="0.01"
                  required
                  defaultValue={10}
                  className="mt-1"
                />
              </label>
              <label className="text-xs font-semibold uppercase">
                Display order
                <Input name="displayOrder" type="number" defaultValue={100} className="mt-1" />
              </label>
              <label className="flex items-center gap-2 text-sm md:col-span-2">
                <input type="hidden" name="isRequired" value="false" />
                <input type="checkbox" name="isRequired" defaultChecked value="true" />
                Required criterion
              </label>
              <label className="text-xs font-semibold uppercase md:col-span-2">
                Description
                <Input name="description" className="mt-1" />
              </label>
              {criterionResult && !criterionResult.ok ? (
                <p className="text-sm text-red-700 md:col-span-2" role="alert">
                  {criterionResult.message}
                </p>
              ) : null}
              <div className="md:col-span-2">
                <Button type="submit" disabled={criterionPending} loading={criterionPending} loadingLabel="Saving…">
                  Add criterion
                </Button>
              </div>
            </form>
          ) : null}

          <ul className="divide-y divide-[var(--issm-border)] border border-[var(--issm-border)]">
            {roundCriteria.map((criterion) => (
              <li
                key={criterion.id}
                className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm"
              >
                <div>
                  <p className="font-semibold">
                    {criterion.name}{" "}
                    <span className="font-mono text-xs text-[var(--issm-muted)]">
                      {criterion.code}
                    </span>
                  </p>
                  <p className="text-xs text-[var(--issm-muted)]">
                    Max {criterion.maximum_score} · order {criterion.display_order} ·{" "}
                    {criterion.is_required ? "Required" : "Optional"} · {criterion.status}
                  </p>
                </div>
                <form data-issm-confirm="delete"
                  action={async (formData) => {
                    report(await setInterviewCriterionStatusAction(formData));
                    router.refresh();
                  }}
                >
                  <input type="hidden" name="institutionId" value={institutionId} />
                  <input type="hidden" name="id" value={criterion.id} />
                  <input
                    type="hidden"
                    name="status"
                    value={criterion.status === "ACTIVE" ? "INACTIVE" : "ACTIVE"}
                  />
                  <Button type="submit" variant="outline">
                    {criterion.status === "ACTIVE" ? "Deactivate" : "Activate"}
                  </Button>
                </form>
              </li>
            ))}
            {effectiveRoundId && roundCriteria.length === 0 ? (
              <li className="p-3 text-sm text-[var(--issm-muted)]">
                No criteria for this round.
              </li>
            ) : null}
          </ul>
          </div>
      </AdmissionsSectionCard>
    </div>
  );
}
