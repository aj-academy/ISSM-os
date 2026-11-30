"use client";
import { useActionResultToast } from "@/components/feedback/use-action-result-toast";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import {
  AdmissionsDataTable,
  AdmissionsEmptyState,
  AdmissionsSectionCard,
  AdmissionsStatusBadge,
} from "@/components/admissions/ui";
import {
  deactivateProgrammeAssignmentRuleAction,
  updateAssignmentSettingsAction,
  upsertProgrammeAssignmentRuleAction,
  type AdmissionsLeadAssignmentActionResult,
} from "@/server/actions/admissions-lead-assignment";
import {
  ADMISSION_LEAD_ASSIGNMENT_FALLBACK_MODES,
  ADMISSION_LEAD_ASSIGNMENT_MODE_LABELS,
  ADMISSION_LEAD_ASSIGNMENT_MODES,
  type AdmissionLeadAssignmentProgrammeRuleListItem,
  type AdmissionLeadAssignmentSettings,
  type AdmissionLeadEligibleCounsellor,
} from "@/types/admissions";

type ProgrammeOption = { id: string; code: string; name: string };
type OfferingOption = { id: string; label: string };

export function AdmissionsLeadAssignmentSetupPanel({
  settings,
  rules,
  counsellors,
  programmes,
  offerings,
  canManageLeadOps,
}: {
  settings: AdmissionLeadAssignmentSettings;
  rules: AdmissionLeadAssignmentProgrammeRuleListItem[];
  counsellors: AdmissionLeadEligibleCounsellor[];
  programmes: ProgrammeOption[];
  offerings: OfferingOption[];
  canManageLeadOps: boolean;
}) {
  const [settingsResult, settingsAction, settingsPending] = useActionState(
    async (_prev: AdmissionsLeadAssignmentActionResult | null, formData: FormData) =>
      updateAssignmentSettingsAction(formData),
    null,
  );
  useActionResultToast(settingsResult);

  const [ruleResult, ruleAction, rulePending] = useActionState(
    async (_prev: AdmissionsLeadAssignmentActionResult | null, formData: FormData) =>
      upsertProgrammeAssignmentRuleAction(formData),
    null,
  );
  useActionResultToast(ruleResult);

  const [statusResult, statusAction, statusPending] = useActionState(
    async (_prev: AdmissionsLeadAssignmentActionResult | null, formData: FormData) =>
      deactivateProgrammeAssignmentRuleAction(formData),
    null,
  );
  useActionResultToast(statusResult);

  return (
    <AdmissionsSectionCard
      title="Lead assignment"
      description="Route new and imported leads to counsellors."
    >
      <div className="space-y-5">
        {canManageLeadOps ? (
          <form data-issm-confirm="save" action={settingsAction} className="flex flex-wrap items-end gap-3">
            <div className="space-y-1">
              <label htmlFor="mode" className="text-xs font-semibold uppercase">
                Assignment mode
              </label>
              <select
                id="mode"
                name="mode"
                defaultValue={settings.mode}
                className="h-10 rounded border border-[var(--issm-border)] bg-white px-3 text-sm"
              >
                {ADMISSION_LEAD_ASSIGNMENT_MODES.map((mode) => (
                  <option key={mode} value={mode}>
                    {ADMISSION_LEAD_ASSIGNMENT_MODE_LABELS[mode]}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label htmlFor="fallbackMode" className="text-xs font-semibold uppercase">
                Fallback mode (Programme based)
              </label>
              <select
                id="fallbackMode"
                name="fallbackMode"
                defaultValue={settings.fallback_mode}
                className="h-10 rounded border border-[var(--issm-border)] bg-white px-3 text-sm"
              >
                {ADMISSION_LEAD_ASSIGNMENT_FALLBACK_MODES.map((mode) => (
                  <option key={mode} value={mode}>
                    {ADMISSION_LEAD_ASSIGNMENT_MODE_LABELS[mode]}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label htmlFor="firstContactSlaMinutes" className="text-xs font-semibold uppercase">
                First-contact SLA (minutes, optional)
              </label>
              <input
                id="firstContactSlaMinutes"
                name="firstContactSlaMinutes"
                type="number"
                min={1}
                max={10080}
                defaultValue={settings.first_contact_sla_minutes ?? ""}
                placeholder="Not set"
                className="h-10 w-40 rounded border border-[var(--issm-border)] bg-white px-3 text-sm"
              />
            </div>
            <Button type="submit" disabled={settingsPending} loading={settingsPending} loadingLabel="Saving…">
              Save settings
            </Button>
            {settingsResult && !settingsResult.ok ? (
              <p className="w-full text-sm text-red-700" role="alert">
                {settingsResult.message}
              </p>
            ) : null}
          </form>
        ) : (
          <div className="rounded border border-dashed border-[var(--issm-line)] bg-[var(--issm-bg)] px-3 py-2 text-sm">
            <p className="m-0">
              Current mode:{" "}
              <span className="font-semibold">{ADMISSION_LEAD_ASSIGNMENT_MODE_LABELS[settings.mode]}</span>{" "}
              · Fallback: {ADMISSION_LEAD_ASSIGNMENT_MODE_LABELS[settings.fallback_mode]}
            </p>
            <p className="m-0 mt-1 text-xs text-[var(--issm-muted)]">
              Only lead-ops managers (Admissions Admin / Manager) can change assignment settings.
            </p>
          </div>
        )}

        <div>
          <h4 className="mb-2 text-sm font-bold text-[var(--issm-ink)]">Programme routing rules</h4>
          {rules.length === 0 ? (
            <AdmissionsEmptyState
              title="No routing rules configured"
              description="Programme-based mode falls back to the configured fallback mode until rules are added."
            />
          ) : (
            <AdmissionsDataTable>
              <thead className="border-b border-[var(--issm-line)] text-[11px] uppercase tracking-wide text-[var(--issm-muted)]">
                <tr>
                  <th className="px-2 py-2 font-semibold">Programme / Offering</th>
                  <th className="px-2 py-2 font-semibold">Assigned counsellor</th>
                  <th className="px-2 py-2 font-semibold">Status</th>
                  {canManageLeadOps ? <th className="px-2 py-2 font-semibold">Action</th> : null}
                </tr>
              </thead>
              <tbody>
                {rules.map((rule) => (
                  <tr key={rule.id} className="border-b border-[var(--issm-line)]">
                    <td className="px-2 py-3">
                      {rule.offering_label ??
                        (rule.programme_code ? `${rule.programme_code} — ${rule.programme_name}` : "—")}
                    </td>
                    <td className="px-2 py-3">{rule.assignee_name ?? rule.assignee_email ?? "—"}</td>
                    <td className="px-2 py-3">
                      <AdmissionsStatusBadge
                        label={rule.status}
                        tone={rule.status === "ACTIVE" ? "success" : "neutral"}
                      />
                    </td>
                    {canManageLeadOps ? (
                      <td className="px-2 py-3">
                        <form data-issm-confirm="delete" action={statusAction}>
                          <input type="hidden" name="id" value={rule.id} />
                          <input
                            type="hidden"
                            name="status"
                            value={rule.status === "ACTIVE" ? "INACTIVE" : "ACTIVE"}
                          />
                          <Button type="submit" size="sm" variant="outline" disabled={statusPending}>
                            {rule.status === "ACTIVE" ? "Deactivate" : "Activate"}
                          </Button>
                        </form>
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </AdmissionsDataTable>
          )}
          {statusResult && !statusResult.ok ? (
            <p className="mt-2 text-sm text-red-700" role="alert">
              {statusResult.message}
            </p>
          ) : null}
        </div>

        {canManageLeadOps ? (
          <form data-issm-confirm="save" action={ruleAction} className="grid gap-3 rounded border border-[var(--issm-border)] p-3 md:grid-cols-4">
            <div className="space-y-1">
              <label htmlFor="programmeId" className="text-xs font-semibold uppercase">
                Programme
              </label>
              <select
                id="programmeId"
                name="programmeId"
                className="h-10 w-full rounded border border-[var(--issm-border)] bg-white px-3 text-sm"
                defaultValue=""
              >
                <option value="">Select programme</option>
                {programmes.map((programme) => (
                  <option key={programme.id} value={programme.id}>
                    {programme.code} — {programme.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label htmlFor="admissionProgramOfferingId" className="text-xs font-semibold uppercase">
                Or a specific offering
              </label>
              <select
                id="admissionProgramOfferingId"
                name="admissionProgramOfferingId"
                className="h-10 w-full rounded border border-[var(--issm-border)] bg-white px-3 text-sm"
                defaultValue=""
              >
                <option value="">Select offering</option>
                {offerings.map((offering) => (
                  <option key={offering.id} value={offering.id}>
                    {offering.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label htmlFor="assigneeUserId" className="text-xs font-semibold uppercase">
                Counsellor
              </label>
              <select
                id="assigneeUserId"
                name="assigneeUserId"
                required
                className="h-10 w-full rounded border border-[var(--issm-border)] bg-white px-3 text-sm"
                defaultValue=""
              >
                <option value="" disabled>
                  Select counsellor
                </option>
                {counsellors.map((counsellor) => (
                  <option key={counsellor.id} value={counsellor.id}>
                    {counsellor.full_name}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex items-end">
              <Button type="submit" disabled={rulePending} loading={rulePending} loadingLabel="Saving…">
                Add rule
              </Button>
            </div>
            {ruleResult && !ruleResult.ok ? (
              <p className="md:col-span-4 text-sm text-red-700" role="alert">
                {ruleResult.message}
              </p>
            ) : null}
          </form>
        ) : null}
      </div>
    </AdmissionsSectionCard>
  );
}
