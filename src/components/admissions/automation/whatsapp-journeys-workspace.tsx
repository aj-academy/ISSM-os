"use client";

import { useActionState, useState } from "react";
import { useActionResultToast } from "@/components/feedback/use-action-result-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  AdmissionsEmptyState,
  AdmissionsSectionCard,
  AdmissionsStatusBadge,
} from "@/components/admissions/ui";
import {
  ensureWhatsAppJourneysAction,
  previewWhatsAppJourneyAction,
  saveWhatsAppJourneyAction,
  type AdmissionsCommunicationsActionResult,
} from "@/server/actions/admissions-communications";
import type { WhatsAppJourneyListItem } from "@/lib/admissions/communications/whatsapp-journeys";
import type { AdmissionCommunicationTemplate } from "@/types/admissions";

function previewText(value: unknown, fallback = "—") {
  if (typeof value === "string" && value.trim()) return value;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (typeof value === "boolean") return value ? "Yes" : "No";
  return fallback;
}

function JourneyPreviewDetails({ preview }: { preview: Record<string, unknown> }) {
  const notes = Array.isArray(preview.notes)
    ? preview.notes.filter((note): note is string => typeof note === "string" && note.trim().length > 0)
    : [];
  const rows: Array<[string, string]> = [
    ["Journey", previewText(preview.journeyKey)],
    ["Audience", preview.audience === "STUDENT" ? "Student" : preview.audience === "COUNSELLOR_INTERNAL" ? "Counsellor" : previewText(preview.audience)],
    ["Channel", preview.channel === "WHATSAPP" ? "WhatsApp" : preview.channel === "EMAIL" ? "Email" : previewText(preview.channel)],
    ["Trigger", previewText(preview.eventType).replaceAll("_", " ").toLowerCase()],
    ["Delay", `${previewText(preview.delaySeconds, "0")} seconds`],
    ["Follow-ups", previewText(preview.maxFollowUps, "0")],
    ["Office hours only", previewText(preview.officeHoursOnly)],
    ["Cancel on reply", previewText(preview.cancelOnInboundReply)],
    ["Enabled", previewText(preview.enabled)],
  ];

  return (
    <div className="mt-2 space-y-2">
      <dl className="grid gap-2 sm:grid-cols-2">
        {rows.map(([label, value]) => (
          <div key={label}>
            <dt className="text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">{label}</dt>
            <dd className="m-0 mt-0.5 capitalize text-[var(--issm-ink)]">{value}</dd>
          </div>
        ))}
      </dl>
      {notes.length > 0 ? (
        <ul className="m-0 list-disc space-y-1 pl-4 text-[var(--issm-muted)]">
          {notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function JourneyCard({
  journey,
  templates,
  canManage,
}: {
  journey: WhatsAppJourneyListItem;
  templates: AdmissionCommunicationTemplate[];
  canManage: boolean;
}) {
  const [saveResult, saveAction, savePending] = useActionState(
    async (_prev: AdmissionsCommunicationsActionResult | null, formData: FormData) =>
      saveWhatsAppJourneyAction(formData),
    null,
  );
  const [previewResult, previewAction, previewPending] = useActionState(
    async (
      _prev: (AdmissionsCommunicationsActionResult & { preview?: Record<string, unknown> }) | null,
      formData: FormData,
    ) => previewWhatsAppJourneyAction(formData),
    null,
  );
  useActionResultToast(saveResult);
  const [enabled, setEnabled] = useState(journey.config.enabled);
  const channelTemplates = templates.filter((t) => t.channel === journey.definition.channel);

  return (
    <AdmissionsSectionCard
      title={journey.definition.name}
      description={journey.definition.description}
      actions={
        <AdmissionsStatusBadge
          label={journey.config.enabled ? "Enabled" : "Disabled"}
          tone={journey.config.enabled ? "success" : "neutral"}
        />
      }
    >
      <dl className="mb-3 grid gap-2 text-[12px] sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <dt className="text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
            Trigger
          </dt>
          <dd className="m-0 mt-0.5 font-medium">{journey.definition.eventType}</dd>
        </div>
        <div>
          <dt className="text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
            Audience
          </dt>
          <dd className="m-0 mt-0.5 font-medium">
            {journey.definition.audience === "STUDENT" ? "Student WhatsApp" : "Counsellor (internal)"}
          </dd>
        </div>
        <div>
          <dt className="text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
            Channel
          </dt>
          <dd className="m-0 mt-0.5 font-medium">{journey.definition.channel}</dd>
        </div>
        <div>
          <dt className="text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
            Pending jobs
          </dt>
          <dd className="m-0 mt-0.5 font-medium">{journey.pendingJobs}</dd>
        </div>
      </dl>

      {journey.enableBlockers.length > 0 ? (
        <ul className="mb-3 list-disc space-y-1 pl-5 text-[12px] text-[var(--issm-danger)]">
          {journey.enableBlockers.map((b) => (
            <li key={b}>{b}</li>
          ))}
        </ul>
      ) : null}

      {journey.config.last_error_summary ? (
        <p className="mb-3 text-[12px] text-[var(--issm-danger)]">
          Last error: {journey.config.last_error_summary}
        </p>
      ) : null}

      {canManage ? (
        <form data-issm-confirm="save" action={saveAction} className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
          <input type="hidden" name="journeyKey" value={journey.definition.key} />
          <input type="hidden" name="enabled" value={enabled ? "true" : "false"} />

          <label className="flex items-center gap-2 text-sm md:col-span-2 lg:col-span-3">
            <input
              type="checkbox"
              checked={enabled}
              onChange={(e) => setEnabled(e.target.checked)}
              disabled={
                !enabled &&
                journey.definition.channel === "WHATSAPP" &&
                journey.enableBlockers.length > 0
              }
            />
            Enable journey
            {!journey.config.enabled ? (
              <span className="text-[11px] text-[var(--issm-muted)]">
                (default off. This does not turn on live sending.)
              </span>
            ) : null}
          </label>

          <label className="text-sm">
            Template
            <select
              name="templateId"
              defaultValue={journey.config.template_id ?? ""}
              className="mt-1 w-full rounded-md border px-3 py-2 text-sm"
            >
              <option value="">Select template</option>
              {channelTemplates.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                  {t.whatsapp_template_name ? ` · ${t.whatsapp_template_name}` : ""}
                </option>
              ))}
            </select>
          </label>

          <label className="text-sm">
            Delay (seconds)
            <Input
              name="delaySeconds"
              type="number"
              min={0}
              max={604800}
              defaultValue={journey.config.delay_seconds}
              className="mt-1"
            />
          </label>

          <label className="text-sm">
            Max follow-ups
            <Input
              name="maxFollowUps"
              type="number"
              min={0}
              max={10}
              defaultValue={journey.config.max_follow_ups}
              className="mt-1"
            />
          </label>

          <label className="flex items-center gap-2 text-sm md:col-span-2 lg:col-span-3">
            <input
              type="checkbox"
              name="officeHoursOnly"
              value="true"
              defaultChecked={journey.config.office_hours_only}
            />
            Respect office hours (institution timezone)
          </label>

          <label className="text-sm">
            Office start hour
            <Input
              name="officeHoursStart"
              type="number"
              min={0}
              max={23}
              defaultValue={journey.config.office_hours_start}
              className="mt-1"
            />
          </label>

          <label className="text-sm">
            Office end hour
            <Input
              name="officeHoursEnd"
              type="number"
              min={1}
              max={24}
              defaultValue={journey.config.office_hours_end}
              className="mt-1"
            />
          </label>

          <div className="flex flex-wrap items-end gap-2 md:col-span-2 lg:col-span-3">
            <Button type="submit" disabled={savePending} size="sm" loading={savePending} loadingLabel="Saving…">
              Save journey
            </Button>
            <Button
              type="submit"
              formAction={previewAction}
              variant="outline"
              size="sm"
              disabled={previewPending}
             loading={previewPending} loadingLabel="Previewing…">
              Preview behaviour
            </Button>
          </div>

          {saveResult ? (
            <p
              className={`text-[12px] md:col-span-2 lg:col-span-3 ${
                saveResult.ok ? "text-[var(--issm-success)]" : "text-[var(--issm-danger)]"
              }`}
            >
              {saveResult.message}
            </p>
          ) : null}
          {previewResult ? (
            <div className="rounded-md border border-[var(--issm-line)] bg-[var(--issm-surface-muted)] p-3 text-[12px] md:col-span-2 lg:col-span-3">
              <p className={previewResult.ok ? "" : "text-[var(--issm-danger)]"}>
                {previewResult.message}
              </p>
              {previewResult.preview ? (
                <JourneyPreviewDetails preview={previewResult.preview} />
              ) : null}
            </div>
          ) : null}
        </form>
      ) : (
        <p className="m-0 text-sm text-[var(--issm-muted)]">
          Lead Desk managers can enable journeys and map templates.
        </p>
      )}
    </AdmissionsSectionCard>
  );
}

export function WhatsAppJourneysWorkspace({
  journeys,
  templates,
  canManage,
}: {
  journeys: WhatsAppJourneyListItem[];
  templates: AdmissionCommunicationTemplate[];
  canManage: boolean;
}) {
  const [ensureResult, ensureAction, ensurePending] = useActionState(
    async (_prev: AdmissionsCommunicationsActionResult | null) => ensureWhatsAppJourneysAction(),
    null,
  );
  useActionResultToast(ensureResult);

  if (journeys.length === 0 && !canManage) {
    return (
      <AdmissionsEmptyState
        title="WhatsApp journeys unavailable"
        description="Only Admissions Admin or Manager can install and manage WhatsApp journeys."
      />
    );
  }

  return (
    <div className="space-y-5">
      <AdmissionsSectionCard
        title="Journey catalog"
        description="Journeys stay disabled until an Admissions manager enables them. Student WhatsApp still requires the channel, live sending, consent, and an approved template. Counsellor escalations use internal email."
      >
        {canManage ? (
          <form data-issm-confirm="save" action={ensureAction} className="flex flex-wrap items-center gap-3">
            <Button type="submit" variant="outline" size="sm" disabled={ensurePending} loading={ensurePending} loadingLabel="Installing…">
              Install / refresh journey catalog
            </Button>
            {ensureResult ? (
              <span
                className={`text-[12px] ${
                  ensureResult.ok ? "text-[var(--issm-success)]" : "text-[var(--issm-danger)]"
                }`}
              >
                {ensureResult.message}
              </span>
            ) : null}
          </form>
        ) : null}
      </AdmissionsSectionCard>

      {journeys.map((journey) => (
        <JourneyCard
          key={journey.definition.key}
          journey={journey}
          templates={templates}
          canManage={canManage}
        />
      ))}
    </div>
  );
}
