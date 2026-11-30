"use client";

import { useActionState } from "react";
import { useActionResultToast } from "@/components/feedback/use-action-result-toast";
import { useGuardedMutation } from "@/components/feedback/use-guarded-mutation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  AdmissionsEmptyState,
  AdmissionsSectionCard,
  AdmissionsStatusBadge,
} from "@/components/admissions/ui";
import {
  saveAutomationRuleAction,
  toggleAutomationRuleAction,
  type AdmissionsCommunicationsActionResult,
} from "@/server/actions/admissions-communications";
import {
  ADMISSION_DOMAIN_EVENT_TYPES,
  ADMISSION_REMINDER_KINDS,
  ADMISSION_REMINDER_MAX_OFFSET_MINUTES,
  type AdmissionReminderKind,
} from "@/lib/admissions/domain-event-policy";
import type { AdmissionAutomationRule, AdmissionCommunicationTemplate } from "@/types/admissions";

const REMINDER_KIND_LABELS: Record<AdmissionReminderKind, string> = {
  FOLLOW_UP: "Lead follow-up due",
  ASSESSMENT: "Assessment scheduled",
  INTERVIEW: "Interview scheduled",
  OFFER_EXPIRY: "Offer expiry",
  COUNSELLING: "Counsellor discussion scheduled",
  FEE_DISCUSSION: "Fee discussion scheduled",
};

export function AutomationRulesWorkspace({
  rules,
  templates,
  canManage,
}: {
  rules: AdmissionAutomationRule[];
  templates: AdmissionCommunicationTemplate[];
  canManage: boolean;
}) {
  const [createResult, createAction, createPending] = useActionState(
    async (_prev: AdmissionsCommunicationsActionResult | null, formData: FormData) =>
      saveAutomationRuleAction(formData),
    null,
  );
  const { report } = useGuardedMutation();
  useActionResultToast(createResult);

  return (
    <div className="space-y-5">
      {canManage ? (
        <AdmissionsSectionCard title="New rule" description="Trigger an outbound message when a domain event occurs.">
          <form data-issm-confirm="save" action={createAction} className="grid gap-3 md:grid-cols-2">
            <label className="text-sm">
              Name
              <Input name="name" required className="mt-1" />
            </label>
            <label className="text-sm">
              Event type
              <select name="eventType" required className="mt-1 w-full rounded-md border px-3 py-2 text-sm">
                {ADMISSION_DOMAIN_EVENT_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {type}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-sm">
              Channel
              <select name="channel" required className="mt-1 w-full rounded-md border px-3 py-2 text-sm">
                <option value="EMAIL">Email</option>
                <option value="WHATSAPP">WhatsApp</option>
              </select>
            </label>
            <label className="text-sm">
              Template
              <select name="templateId" required className="mt-1 w-full rounded-md border px-3 py-2 text-sm">
                {templates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} ({t.channel})
                  </option>
                ))}
              </select>
            </label>
            <label className="text-sm">
              Recipient
              <select name="recipientType" required className="mt-1 w-full rounded-md border px-3 py-2 text-sm">
                <option value="LEAD">Lead</option>
                <option value="APPLICANT">Applicant</option>
                <option value="ASSIGNED_COUNSELLOR">Assigned counsellor</option>
                <option value="CUSTOM_EMAIL">Custom email</option>
              </select>
            </label>
            <label className="text-sm">
              Custom email (required for Custom email recipient)
              <Input name="customEmail" type="email" className="mt-1" />
            </label>
            <label className="text-sm">
              Delay seconds
              <Input name="delaySeconds" type="number" min={0} defaultValue={0} className="mt-1" />
            </label>
            <label className="text-sm">
              Reminder type (REMINDER_DUE rules only)
              <select name="reminderKind" defaultValue="" className="mt-1 w-full rounded-md border px-3 py-2 text-sm">
                <option value="">Not a reminder</option>
                {ADMISSION_REMINDER_KINDS.map((kind) => (
                  <option key={kind} value={kind}>
                    {REMINDER_KIND_LABELS[kind]}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-sm">
              Reminder lead time (minutes before)
              <Input
                name="reminderOffsetMinutes"
                type="number"
                min={0}
                max={ADMISSION_REMINDER_MAX_OFFSET_MINUTES}
                className="mt-1"
              />
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="enabled" value="true" />
              Enable immediately (rules are created disabled by default)
            </label>
            <div className="flex items-end">
              <Button type="submit" disabled={createPending || templates.length === 0} loading={createPending} loadingLabel="Saving…">
                Create rule
              </Button>
            </div>
          </form>
          {createResult ? (
            <p className={`mt-2 text-sm ${createResult.ok ? "text-green-700" : "text-red-700"}`}>
              {createResult.message}
            </p>
          ) : null}
        </AdmissionsSectionCard>
      ) : null}

      <AdmissionsSectionCard title="Rules" description={`${rules.length} automation rule(s)`}>
        {rules.length === 0 ? (
          <AdmissionsEmptyState title="No rules yet" description="Create a rule to start automated messaging." />
        ) : (
          <ul className="divide-y divide-[var(--issm-border)]">
            {rules.map((rule) => (
              <li key={rule.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                <div>
                  <p className="m-0 font-medium">{rule.name}</p>
                  <p className="m-0 text-[var(--issm-muted)]">
                    {rule.event_type} · {rule.channel} · {rule.recipient_type}
                    {rule.delay_seconds > 0 ? ` · delay ${rule.delay_seconds}s` : ""}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <AdmissionsStatusBadge
                    label={rule.enabled ? "Enabled" : "Disabled"}
                    tone={rule.enabled ? "success" : "neutral"}
                  />
                  {canManage ? (
                    <form data-issm-confirm="save"
                      action={async (formData) => {
                        report(await toggleAutomationRuleAction(formData));
                      }}
                    >
                      <input type="hidden" name="ruleId" value={rule.id} />
                      <input type="hidden" name="enabled" value={rule.enabled ? "false" : "true"} />
                      <Button type="submit" size="sm" variant="outline">
                        {rule.enabled ? "Disable" : "Enable"}
                      </Button>
                    </form>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </AdmissionsSectionCard>
    </div>
  );
}
