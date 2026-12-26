"use client";
import { useActionResultToast } from "@/components/feedback/use-action-result-toast";

import { useActionState, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  AdmissionsSectionCard,
  AdmissionsStatusBadge,
} from "@/components/admissions/ui";
import {
  createManualCommunicationAction,
  saveWhatsAppConsentAction,
  type AdmissionsCommunicationsActionResult,
} from "@/server/actions/admissions-communications";
import { staffCommunicationDeliveryLabel } from "@/lib/admissions/staff-email-status";
import type { AdmissionCommunicationJob, AdmissionCommunicationTemplate } from "@/types/admissions";
import type { WhatsAppConsentStatus } from "@/lib/admissions/communications/whatsapp-security";

function newOperationKey() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return "00000000-0000-4000-8000-000000000000";
}

export type WhatsAppManualComposerProps = {
  leadId: string;
  leadName: string;
  mobile: string | null;
  templates: AdmissionCommunicationTemplate[];
  consentStatus: WhatsAppConsentStatus | null;
  recentJobs?: AdmissionCommunicationJob[];
  canManage: boolean;
  /** When true, skip the outer section card (parent already provides chrome). */
  embedded?: boolean;
};

export function WhatsAppManualComposer({
  leadId,
  leadName,
  mobile,
  templates,
  consentStatus,
  recentJobs = [],
  canManage,
  embedded = false,
}: WhatsAppManualComposerProps) {
  const router = useRouter();
  const [templateId, setTemplateId] = useState(templates[0]?.id ?? "");
  const [operationKey, setOperationKey] = useState(newOperationKey);
  const selected = useMemo(
    () => templates.find((t) => t.id === templateId) ?? null,
    [templates, templateId],
  );

  const [sendResult, sendAction, sendPending] = useActionState(
    async (_prev: (AdmissionsCommunicationsActionResult & { jobId?: string }) | null, formData: FormData) => {
      const next = await createManualCommunicationAction(formData);
      if (next.ok) {
        setOperationKey(newOperationKey());
        router.refresh();
      }
      return next;
    },
    null,
  );
  useActionResultToast(sendResult);

  const [consentResult, consentAction, consentPending] = useActionState(
    async (_prev: AdmissionsCommunicationsActionResult | null, formData: FormData) => {
      const next = await saveWhatsAppConsentAction(formData);
      if (next.ok) router.refresh();
      return next;
    },
    null,
  );
  useActionResultToast(consentResult);

  if (!canManage) return null;

  const lastWhatsApp = recentJobs.find((j) => j.channel === "WHATSAPP") ?? null;

  const body = (
    <div className="grid gap-4">
      <div className="grid gap-1 text-sm">
        <p className="m-0 text-[var(--issm-muted)]">
          To: <strong className="text-[var(--issm-ink)]">{leadName}</strong>
          {mobile ? ` · ${mobile}` : " · No mobile on file"}
        </p>
        <p className="m-0 text-[11px] text-[var(--issm-muted)]">
          Consent: {consentStatus ?? "UNKNOWN"} · Channel and live sending are checked before send
        </p>
      </div>

      <form
        data-issm-confirm="save"
        key={consentStatus ?? "none"}
        action={consentAction}
        className="flex flex-wrap items-end gap-2"
      >
        <input type="hidden" name="leadId" value={leadId} />
        <input type="hidden" name="source" value="STAFF" />
        <label className="grid gap-1 text-sm">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
            Record consent
          </span>
          <select
            name="status"
            className="h-9 rounded-md border border-[var(--issm-border)] bg-white px-2"
            defaultValue={consentStatus ?? ""}
            required
          >
            <option value="" disabled>
              Select status
            </option>
            <option value="GRANTED">Granted</option>
            <option value="DENIED">Denied</option>
            <option value="OPTED_OUT">Opted out</option>
            <option value="UNKNOWN">Unknown</option>
          </select>
        </label>
        <Button
          type="submit"
          size="sm"
          variant="outline"
          disabled={consentPending}
          loading={consentPending}
          loadingLabel="Saving…"
        >
          Save consent
        </Button>
        {consentResult && !consentResult.ok ? (
          <p className="m-0 w-full text-xs text-red-700">{consentResult.message}</p>
        ) : null}
        {consentResult?.ok ? (
          <p className="m-0 w-full text-xs text-emerald-800">{consentResult.message}</p>
        ) : null}
      </form>

      <form data-issm-confirm="save" action={sendAction} className="grid gap-3">
        <input type="hidden" name="channel" value="WHATSAPP" />
        <input type="hidden" name="recipientType" value="LEAD" />
        <input type="hidden" name="leadId" value={leadId} />
        <input type="hidden" name="operationKey" value={operationKey} />
        <label className="grid gap-1 text-sm">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
            Approved template
          </span>
          <select
            name="templateId"
            className="h-9 rounded-md border border-[var(--issm-border)] bg-white px-2"
            value={templateId}
            onChange={(e) => setTemplateId(e.target.value)}
            required
          >
            {templates.length === 0 ? (
              <option value="">No active WhatsApp templates</option>
            ) : (
              templates.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                  {t.whatsapp_template_name ? ` (${t.whatsapp_template_name})` : ""}
                </option>
              ))
            )}
          </select>
        </label>
        {selected ? (
          <div className="rounded-md border border-[var(--issm-border)] bg-[var(--issm-surface-muted)] p-3 text-sm">
            <p className="m-0 text-[11px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
              Preview
            </p>
            <p className="m-0 mt-1 whitespace-pre-wrap text-[var(--issm-ink)]">
              {selected.body_text || selected.whatsapp_template_name || "—"}
            </p>
            <p className="m-0 mt-2 text-[11px] text-[var(--issm-muted)]">
              Language: {selected.whatsapp_language ?? "en"} · Meta template:{" "}
              {selected.whatsapp_template_name ?? "not set"}
            </p>
          </div>
        ) : null}
        <Button
          type="submit"
          disabled={sendPending || !templateId || templates.length === 0 || !mobile}
          loading={sendPending}
          loadingLabel="Queueing…"
        >
          Queue WhatsApp message
        </Button>
        {sendResult && !sendResult.ok ? (
          <p className="m-0 text-xs text-red-700">{sendResult.message}</p>
        ) : null}
        {sendResult?.ok ? (
          <p className="m-0 text-xs text-emerald-800">
            {sendResult.message}
            {sendResult.jobId ? ` · Job ${sendResult.jobId}` : ""}
          </p>
        ) : null}
      </form>

      {lastWhatsApp ? (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-[var(--issm-muted)]">Latest WhatsApp job:</span>
          <AdmissionsStatusBadge
            label={staffCommunicationDeliveryLabel({
              channel: lastWhatsApp.channel,
              status: lastWhatsApp.status,
              providerMessageId: lastWhatsApp.provider_message_id,
            })}
            tone={
              lastWhatsApp.status === "FAILED"
                ? "danger"
                : lastWhatsApp.status === "PENDING" || lastWhatsApp.status === "PROCESSING"
                  ? "info"
                  : "success"
            }
          />
          <code className="text-[11px]">{lastWhatsApp.id}</code>
        </div>
      ) : null}
    </div>
  );

  if (embedded) return body;

  return (
    <AdmissionsSectionCard
      title="WhatsApp message"
      description="Queues an approved template through the communication worker. Never sends from the browser."
    >
      {body}
    </AdmissionsSectionCard>
  );
}
