"use client";
import { useActionResultToast } from "@/components/feedback/use-action-result-toast";
import { useGuardedMutation } from "@/components/feedback/use-guarded-mutation";

import { useActionState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  AdmissionsSectionCard,
} from "@/components/admissions/ui";
import { Input } from "@/components/ui/input";
import {
  createAssessmentDefinitionAction,
  createEligibilityRuleAction,
  createProgramAssessmentAction,
  setAssessmentDefinitionStatusAction,
  setEligibilityRuleStatusAction,
  setProgramAssessmentStatusAction,
  type AdmissionsPhase5ActionResult,
} from "@/server/actions/admissions-phase5";
import {
  ADMISSION_ASSESSMENT_TYPES,
  ADMISSION_ASSESSMENT_TYPE_LABELS,
  ADMISSION_ELIGIBILITY_RULE_CATEGORIES,
  ADMISSION_ELIGIBILITY_RULE_CATEGORY_LABELS,
  ADMISSION_PROGRAM_ASSESSMENT_LEVELS,
  type AdmissionAssessmentDefinition,
  type AdmissionEligibilityRule,
  type AdmissionProgramAssessment,
  type AdmissionProgramOfferingListItem,
} from "@/types/admissions";

export function EligibilityAssessmentSetupPanel({
  eligibilityRules,
  assessmentDefinitions,
  programAssessments,
  offerings,
  selectedOfferingId,
  institutionId,
}: {
  eligibilityRules: AdmissionEligibilityRule[];
  assessmentDefinitions: AdmissionAssessmentDefinition[];
  programAssessments: AdmissionProgramAssessment[];
  offerings: AdmissionProgramOfferingListItem[];
  selectedOfferingId: string;
  institutionId: string;
}) {
  const router = useRouter();
  const { report } = useGuardedMutation();
  const activeAssessments = assessmentDefinitions.filter((row) => row.status === "ACTIVE");

  const [ruleResult, ruleAction, rulePending] = useActionState(
    async (_prev: AdmissionsPhase5ActionResult | null, formData: FormData) => {
      const result = await createEligibilityRuleAction(formData);
      if (result.ok) router.refresh();
      return result;
    },
    null,
  );
  useActionResultToast(ruleResult);

  const [assessmentResult, assessmentAction, assessmentPending] = useActionState(
    async (_prev: AdmissionsPhase5ActionResult | null, formData: FormData) => {
      const result = await createAssessmentDefinitionAction(formData);
      if (result.ok) router.refresh();
      return result;
    },
    null,
  );
  useActionResultToast(assessmentResult);

  const [mapResult, mapAction, mapPending] = useActionState(
    async (_prev: AdmissionsPhase5ActionResult | null, formData: FormData) => {
      const result = await createProgramAssessmentAction(formData);
      if (result.ok) router.refresh();
      return result;
    },
    null,
  );
  useActionResultToast(mapResult);

  return (
    <div className="space-y-6">
      <AdmissionsSectionCard title="Eligibility rules" description="Offering-level eligibility for human review.">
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
            <form data-issm-confirm="save" action={ruleAction} className="grid gap-3 md:grid-cols-2">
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
                Category
                <select
                  name="category"
                  required
                  defaultValue="ACADEMIC"
                  className="mt-1 h-10 w-full rounded border border-[var(--issm-border)] bg-white px-3 text-sm"
                >
                  {ADMISSION_ELIGIBILITY_RULE_CATEGORIES.map((category) => (
                    <option key={category} value={category}>
                      {ADMISSION_ELIGIBILITY_RULE_CATEGORY_LABELS[category]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-xs font-semibold uppercase">
                Display order
                <Input name="displayOrder" type="number" defaultValue={100} className="mt-1" />
              </label>
              <label className="text-xs font-semibold uppercase">
                Minimum %
                <Input name="minimum_percentage" type="number" step="0.01" className="mt-1" />
              </label>
              <label className="text-xs font-semibold uppercase">
                Required qualification
                <Input name="required_qualification" className="mt-1" />
              </label>
              <label className="flex items-center gap-2 text-sm md:col-span-2">
                <input type="hidden" name="isMandatory" value="false" />
                <input type="checkbox" name="isMandatory" defaultChecked value="true" />
                Mandatory rule
              </label>
              {ruleResult && !ruleResult.ok ? (
                <p className="text-sm text-red-700 md:col-span-2" role="alert">
                  {ruleResult.message}
                </p>
              ) : null}
              <div className="md:col-span-2">
                <Button type="submit" disabled={rulePending} loading={rulePending} loadingLabel="Saving…">
                  Add eligibility rule
                </Button>
              </div>
            </form>
          ) : null}

          <ul className="divide-y divide-[var(--issm-border)] border border-[var(--issm-border)]">
            {eligibilityRules.map((rule) => (
              <li key={rule.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
                <div>
                  <p className="font-semibold">
                    {rule.name}{" "}
                    <span className="font-mono text-xs text-[var(--issm-muted)]">{rule.code}</span>
                  </p>
                  <p className="text-xs text-[var(--issm-muted)]">
                    {ADMISSION_ELIGIBILITY_RULE_CATEGORY_LABELS[rule.category]} ·{" "}
                    {rule.is_mandatory ? "Mandatory" : "Optional"} · {rule.status}
                  </p>
                </div>
                <form data-issm-confirm="delete"
                  action={async (formData) => {
                    report(await setEligibilityRuleStatusAction(formData));
                    router.refresh();
                  }}
                >
                  <input type="hidden" name="institutionId" value={institutionId} />
                  <input type="hidden" name="id" value={rule.id} />
                  <input
                    type="hidden"
                    name="status"
                    value={rule.status === "ACTIVE" ? "INACTIVE" : "ACTIVE"}
                  />
                  <Button type="submit" variant="outline">
                    {rule.status === "ACTIVE" ? "Deactivate" : "Activate"}
                  </Button>
                </form>
              </li>
            ))}
            {selectedOfferingId && eligibilityRules.length === 0 ? (
              <li className="p-3 text-sm text-[var(--issm-muted)]">No eligibility rules yet.</li>
            ) : null}
          </ul>
          </div>
      </AdmissionsSectionCard>

      <AdmissionsSectionCard title="Assessment definitions" description="Institution catalogue for MET and related assessments.">
          <div className="space-y-4">
          <form data-issm-confirm="save" action={assessmentAction} className="grid gap-3 md:grid-cols-2">
            <input type="hidden" name="institutionId" value={institutionId} />
            <label className="text-xs font-semibold uppercase">
              Code
              <Input name="code" required className="mt-1" />
            </label>
            <label className="text-xs font-semibold uppercase">
              Name
              <Input name="name" required className="mt-1" />
            </label>
            <label className="text-xs font-semibold uppercase">
              Type
              <select
                name="assessmentType"
                defaultValue="MET"
                className="mt-1 h-10 w-full rounded border border-[var(--issm-border)] bg-white px-3 text-sm"
              >
                {ADMISSION_ASSESSMENT_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {ADMISSION_ASSESSMENT_TYPE_LABELS[type]}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs font-semibold uppercase">
              Duration (minutes)
              <Input name="durationMinutes" type="number" className="mt-1" />
            </label>
            <label className="text-xs font-semibold uppercase">
              Maximum marks
              <Input name="maximumMarks" type="number" defaultValue={100} required className="mt-1" />
            </label>
            <label className="text-xs font-semibold uppercase">
              Pass marks
              <Input name="passMarks" type="number" defaultValue={50} required className="mt-1" />
            </label>
            {assessmentResult && !assessmentResult.ok ? (
              <p className="text-sm text-red-700 md:col-span-2" role="alert">
                {assessmentResult.message}
              </p>
            ) : null}
            <div className="md:col-span-2">
              <Button type="submit" disabled={assessmentPending} loading={assessmentPending} loadingLabel="Saving…">
                Create assessment
              </Button>
            </div>
          </form>

          <ul className="divide-y divide-[var(--issm-border)] border border-[var(--issm-border)]">
            {assessmentDefinitions.map((row) => (
              <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
                <div>
                  <p className="font-semibold">
                    {row.name}{" "}
                    <span className="font-mono text-xs text-[var(--issm-muted)]">{row.code}</span>
                  </p>
                  <p className="text-xs text-[var(--issm-muted)]">
                    {ADMISSION_ASSESSMENT_TYPE_LABELS[row.assessment_type]} · max{" "}
                    {row.maximum_marks} · pass {row.pass_marks} · {row.status}
                  </p>
                </div>
                <form data-issm-confirm="delete"
                  action={async (formData) => {
                    report(await setAssessmentDefinitionStatusAction(formData));
                    router.refresh();
                  }}
                >
                  <input type="hidden" name="institutionId" value={institutionId} />
                  <input type="hidden" name="id" value={row.id} />
                  <input
                    type="hidden"
                    name="status"
                    value={row.status === "ACTIVE" ? "INACTIVE" : "ACTIVE"}
                  />
                  <Button type="submit" variant="outline">
                    {row.status === "ACTIVE" ? "Deactivate" : "Activate"}
                  </Button>
                </form>
              </li>
            ))}
          </ul>
          </div>
      </AdmissionsSectionCard>

      <AdmissionsSectionCard title="Programme assessment mapping" description="Attach assessments to the selected offering.">
          <div className="space-y-4">
          {selectedOfferingId ? (
            <form data-issm-confirm="save" action={mapAction} className="grid gap-3 md:grid-cols-2">
              <input type="hidden" name="institutionId" value={institutionId} />
              <input
                type="hidden"
                name="admissionProgramOfferingId"
                value={selectedOfferingId}
              />
              <label className="text-xs font-semibold uppercase">
                Assessment
                <select
                  name="assessmentDefinitionId"
                  required
                  defaultValue=""
                  className="mt-1 h-10 w-full rounded border border-[var(--issm-border)] bg-white px-3 text-sm"
                >
                  <option value="" disabled>
                    Select assessment
                  </option>
                  {activeAssessments.map((row) => (
                    <option key={row.id} value={row.id}>
                      {row.name} ({row.code})
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-xs font-semibold uppercase">
                Level
                <select
                  name="requirementLevel"
                  defaultValue="REQUIRED"
                  className="mt-1 h-10 w-full rounded border border-[var(--issm-border)] bg-white px-3 text-sm"
                >
                  {ADMISSION_PROGRAM_ASSESSMENT_LEVELS.map((level) => (
                    <option key={level} value={level}>
                      {level}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-xs font-semibold uppercase">
                Maximum attempts
                <Input name="maximumAttempts" type="number" defaultValue={2} min={1} max={10} className="mt-1" />
              </label>
              <label className="text-xs font-semibold uppercase">
                Pass marks override
                <Input name="passMarksOverride" type="number" className="mt-1" />
              </label>
              <label className="text-xs font-semibold uppercase md:col-span-2">
                Instructions
                <Input name="instructions" className="mt-1" />
              </label>
              {mapResult && !mapResult.ok ? (
                <p className="text-sm text-red-700 md:col-span-2" role="alert">
                  {mapResult.message}
                </p>
              ) : null}
              <div className="md:col-span-2">
                <Button type="submit" disabled={mapPending || activeAssessments.length === 0} loading={mapPending} loadingLabel="Saving…">
                  Map assessment
                </Button>
              </div>
            </form>
          ) : null}

          <ul className="divide-y divide-[var(--issm-border)] border border-[var(--issm-border)]">
            {programAssessments.map((row) => (
              <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
                <div>
                  <p className="font-semibold">
                    {row.assessment_name}{" "}
                    <span className="font-mono text-xs text-[var(--issm-muted)]">
                      {row.assessment_code}
                    </span>
                  </p>
                  <p className="text-xs text-[var(--issm-muted)]">
                    {row.requirement_level} · max attempts {row.maximum_attempts} · {row.status}
                  </p>
                </div>
                <form data-issm-confirm="delete"
                  action={async (formData) => {
                    report(await setProgramAssessmentStatusAction(formData));
                    router.refresh();
                  }}
                >
                  <input type="hidden" name="institutionId" value={institutionId} />
                  <input type="hidden" name="id" value={row.id} />
                  <input
                    type="hidden"
                    name="status"
                    value={row.status === "ACTIVE" ? "INACTIVE" : "ACTIVE"}
                  />
                  <Button type="submit" variant="outline">
                    {row.status === "ACTIVE" ? "Deactivate" : "Activate"}
                  </Button>
                </form>
              </li>
            ))}
          </ul>
          </div>
      </AdmissionsSectionCard>
    </div>
  );
}
