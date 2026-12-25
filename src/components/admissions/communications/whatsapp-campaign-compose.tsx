"use client";

import { useEffect, useState } from "react";
import { Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  AdmissionsEmptyState,
  AdmissionsErrorState,
  AdmissionsField,
  AdmissionsSectionCard,
} from "@/components/admissions/ui";
import { CampaignRecipientSelector } from "@/components/admissions/communications/campaign-recipient-selector";
import { CampaignReportPanel } from "@/components/admissions/communications/campaign-report-panel";
import { formatDisplayDateTime } from "@/lib/datetime/display-format";

type TemplateOption = {
  id: string;
  name: string;
  meta_status: string | null;
  meta_category: string | null;
};

type CampaignRow = {
  id: string;
  name: string;
  status: string;
  eligible_count: number;
  queued_count: number;
  successful_count?: number;
  failed_count?: number;
  created_at: string;
};

export function WhatsAppCampaignCompose() {
  const [selection, setSelection] = useState<{
    leadIds: string[];
    snapshotId: string | null;
    eligible: number;
    selected: number;
  }>({
    leadIds: [],
    snapshotId: null,
    eligible: 0,
    selected: 0,
  });
  const [name, setName] = useState("");
  const [templateId, setTemplateId] = useState("");
  const [scheduledFor, setScheduledFor] = useState("");
  const [templates, setTemplates] = useState<TemplateOption[]>([]);
  const [campaigns, setCampaigns] = useState<CampaignRow[]>([]);
  const [liveEnabled, setLiveEnabled] = useState(false);
  const [estimate, setEstimate] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  async function post(body: Record<string, unknown>) {
    const response = await fetch("/api/admissions/communications/whatsapp-campaigns", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const payload = (await response.json()) as Record<string, unknown>;
    if (!response.ok || payload.ok !== true) {
      throw new Error(typeof payload.message === "string" ? payload.message : "Campaign action failed.");
    }
    return payload;
  }

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/admissions/communications/whatsapp-campaigns", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "workspace" }),
      signal: controller.signal,
    })
      .then(async (response) => {
        const payload = (await response.json()) as Record<string, unknown>;
        if (!response.ok || payload.ok !== true) {
          throw new Error(typeof payload.message === "string" ? payload.message : "Unable to load WhatsApp campaigns.");
        }
        setTemplates((payload.templates as TemplateOption[]) ?? []);
        setCampaigns((payload.campaigns as CampaignRow[]) ?? []);
        setLiveEnabled(payload.liveEnabled === true);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : "Unable to load WhatsApp campaigns.");
      });
    return () => controller.abort();
  }, []);

  async function run(action: string, extra: Record<string, unknown> = {}) {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const payload = await post({
        action,
        name,
        templateId,
        scheduledFor: scheduledFor ? new Date(scheduledFor).toISOString() : null,
        leadIds: selection.leadIds,
        snapshotId: selection.snapshotId,
        ...extra,
      });
      if (action === "preview") {
        const billable = (payload.estimate as { billable?: number } | undefined)?.billable ?? payload.eligible;
        setEstimate(`Eligible ${Number(payload.eligible ?? 0)}. Estimated billable Meta messages: ${Number(billable ?? 0)}.`);
      } else if (action === "queue") {
        setMessage(`Campaign acknowledged. Queued ${Number(payload.queued ?? 0)} of ${Number(payload.eligible ?? 0)} eligible recipients.`);
      } else if (action === "draft") {
        setMessage("Draft saved. Live WhatsApp sending remains switched off until explicit approval.");
      }
      const workspace = await post({ action: "workspace" });
      setCampaigns((workspace.campaigns as CampaignRow[]) ?? []);
      setLiveEnabled(workspace.liveEnabled === true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Campaign action failed.");
    } finally {
      setBusy(false);
    }
  }

  const approved = templates.filter((template) => String(template.meta_status ?? "").toUpperCase() === "APPROVED");

  return (
    <div className="space-y-4">
      <CampaignRecipientSelector channel="WHATSAPP" onSelectionChange={setSelection} />
      <AdmissionsSectionCard
        title="Compose WhatsApp campaign"
        description="Official Meta Cloud API templates only. Direct WABA billing. No third-party gateway."
      >
        <p className="m-0 text-[12px] text-[var(--issm-muted)]">
          Live sending is {liveEnabled ? "enabled" : "switched off"}. Campaign queueing stays blocked while the kill switch is off.
        </p>
        <div className="mt-3 grid gap-3 lg:grid-cols-2">
          <AdmissionsField label="Campaign name" id="whatsapp-campaign-name">
            <input id="whatsapp-campaign-name" value={name} onChange={(event) => setName(event.target.value)} placeholder="Interview reminder" className="h-9 w-full rounded-md border border-[var(--issm-line)] px-2 text-sm" />
          </AdmissionsField>
          <AdmissionsField label="Approved WhatsApp template" id="whatsapp-campaign-template" help="Only Meta-approved WhatsApp templates are listed.">
            <select id="whatsapp-campaign-template" value={templateId} onChange={(event) => setTemplateId(event.target.value)} className="h-9 w-full rounded-md border border-[var(--issm-line)] px-2 text-sm">
              <option value="">Select an approved Meta template</option>
              {approved.map((template) => (
                <option key={template.id} value={template.id}>
                  {template.name} · {template.meta_category ?? "category pending"} · {template.meta_status}
                </option>
              ))}
            </select>
          </AdmissionsField>
          <AdmissionsField label="Schedule (optional)" id="whatsapp-campaign-schedule">
            <input id="whatsapp-campaign-schedule" type="datetime-local" value={scheduledFor} onChange={(event) => setScheduledFor(event.target.value)} className="h-9 w-full max-w-xs rounded-md border border-[var(--issm-line)] px-2 text-sm" />
          </AdmissionsField>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <Button type="button" size="compact" variant="outline" loading={busy} onClick={() => void run("preview")}>Preview</Button>
          <Button type="button" size="compact" variant="outline" loading={busy} onClick={() => void run("draft")}>Save draft</Button>
          <Button type="button" size="compact" loading={busy} disabled={!liveEnabled || selection.eligible === 0 || !templateId} onClick={() => void run("queue")}>
            <Send className="size-3.5" aria-hidden />
            {scheduledFor ? "Schedule campaign" : "Send now"}
          </Button>
        </div>
        {selection.eligible === 0 ? (
          <p className="mt-2 m-0 text-[12px] text-[var(--issm-muted)]">
            Send now stays disabled until at least one selected contact has WhatsApp consent.
          </p>
        ) : null}
        {estimate ? <p className="mt-2 m-0 text-[12px]">{estimate}</p> : null}
        {message ? <p className="mt-2 m-0 text-[12px]">{message}</p> : null}
        {error ? <AdmissionsErrorState title="WhatsApp campaign" description={error} /> : null}
      </AdmissionsSectionCard>
      <AdmissionsSectionCard title="Campaign history" description="Pause, resume, or cancel pending WhatsApp sends.">
        {campaigns.length === 0 ? (
          <AdmissionsEmptyState title="No WhatsApp campaigns yet" description="Drafts and queued campaigns appear here." />
        ) : (
          <ul className="m-0 list-none space-y-2 p-0">
            {campaigns.map((campaign) => (
              <li key={campaign.id} className="rounded-md border border-[var(--issm-line)] p-2 text-[12px]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="m-0 font-semibold">{campaign.name}</p>
                    <p className="m-0 text-[var(--issm-muted)]">
                      {campaign.status} · eligible {campaign.eligible_count} · queued {campaign.queued_count}
                      {campaign.status === "COMPLETED"
                        ? ` · successful ${campaign.successful_count ?? 0} · failed ${campaign.failed_count ?? 0}`
                        : ""}{" "}
                      · {formatDisplayDateTime(campaign.created_at)}
                    </p>
                  </div>
                  <div className="flex gap-1">
                    <Button type="button" size="row" variant="outline" onClick={() => void run("pause", { campaignId: campaign.id })}>Pause</Button>
                    <Button type="button" size="row" variant="outline" onClick={() => void run("resume", { campaignId: campaign.id })}>Resume</Button>
                    <Button type="button" size="row" variant="destructive" onClick={() => void run("cancel", { campaignId: campaign.id })}>Cancel</Button>
                  </div>
                </div>
                <CampaignReportPanel
                  channel="WHATSAPP"
                  campaignId={campaign.id}
                  endpoint="/api/admissions/communications/whatsapp-campaigns"
                />
              </li>
            ))}
          </ul>
        )}
      </AdmissionsSectionCard>
    </div>
  );
}
