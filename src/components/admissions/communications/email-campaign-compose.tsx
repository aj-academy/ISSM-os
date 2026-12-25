"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  AdmissionsEmptyState,
  AdmissionsErrorState,
  AdmissionsSectionCard,
} from "@/components/admissions/ui";
import { CampaignRecipientSelector } from "@/components/admissions/communications/campaign-recipient-selector";
import { CampaignReportPanel } from "@/components/admissions/communications/campaign-report-panel";
import { formatDisplayDateTime } from "@/lib/datetime/display-format";

type CampaignRow = {
  id: string;
  name: string;
  subject: string;
  status: string;
  scheduled_for: string | null;
  selected_count: number;
  eligible_count: number;
  queued_count: number;
  created_at: string;
};

type SelectionState = {
  leadIds: string[];
  snapshotId: string | null;
};

export function EmailCampaignCompose() {
  const [selection, setSelection] = useState<SelectionState>({ leadIds: [], snapshotId: null });
  const [name, setName] = useState("");
  const [subject, setSubject] = useState("");
  const [bodyText, setBodyText] = useState("");
  const [scheduledFor, setScheduledFor] = useState("");
  const [preview, setPreview] = useState<string | null>(null);
  const [campaigns, setCampaigns] = useState<CampaignRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  async function post(body: Record<string, unknown>) {
    const response = await fetch("/api/admissions/communications/email-campaigns", {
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

  async function refreshCampaigns() {
    const payload = await post({ action: "list" });
    setCampaigns((payload.campaigns as CampaignRow[]) ?? []);
  }

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/admissions/communications/email-campaigns", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "list" }),
      signal: controller.signal,
    })
      .then(async (response) => {
        const payload = (await response.json()) as Record<string, unknown>;
        if (!response.ok || payload.ok !== true) {
          throw new Error(typeof payload.message === "string" ? payload.message : "Unable to load campaigns.");
        }
        setCampaigns((payload.campaigns as CampaignRow[]) ?? []);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : "Unable to load campaigns.");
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
        subject,
        bodyText,
        scheduledFor: scheduledFor ? new Date(scheduledFor).toISOString() : null,
        leadIds: selection.leadIds,
        snapshotId: selection.snapshotId,
        ...extra,
      });
      if (action === "preview") {
        const sample = payload.preview as { subject?: string; bodyText?: string; displayName?: string } | null;
        setPreview(
          sample
            ? `${sample.displayName ?? "Recipient"}\n${sample.subject ?? ""}\n\n${sample.bodyText ?? ""}`
            : "No eligible recipient is available for preview.",
        );
      } else if (action === "queue") {
        setMessage(
          `Campaign acknowledged. Queued ${Number(payload.queued ?? 0)} of ${Number(payload.eligible ?? 0)} eligible recipients.`,
        );
      } else if (action === "test") {
        setMessage("Test email queued to your staff address only.");
      } else if (action === "draft") {
        setMessage("Draft saved.");
      }
      await refreshCampaigns();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Campaign action failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <CampaignRecipientSelector channel="EMAIL" onSelectionChange={setSelection} />

      <AdmissionsSectionCard
        title="Compose campaign"
        description="Each eligible contact is queued individually. Recipient lists are never placed in the email body."
      >
        <div className="grid gap-2">
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Campaign name"
            className="h-8 rounded-md border border-[var(--issm-line)] px-2 text-[12px]"
          />
          <input
            value={subject}
            onChange={(event) => setSubject(event.target.value)}
            placeholder="Subject. Use {{lead_name}} for personalization."
            className="h-8 rounded-md border border-[var(--issm-line)] px-2 text-[12px]"
          />
          <textarea
            value={bodyText}
            onChange={(event) => setBodyText(event.target.value)}
            placeholder="Message body"
            rows={8}
            className="rounded-md border border-[var(--issm-line)] px-2 py-1.5 text-[12px]"
          />
          <label className="grid max-w-xs gap-1 text-[11px] font-semibold text-[var(--issm-muted)]">
            Schedule (optional)
            <input
              type="datetime-local"
              value={scheduledFor}
              onChange={(event) => setScheduledFor(event.target.value)}
              className="h-8 rounded-md border border-[var(--issm-line)] px-2 text-[12px]"
            />
          </label>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button type="button" size="compact" variant="outline" loading={busy} onClick={() => void run("preview")}>
            Preview
          </Button>
          <Button type="button" size="compact" variant="outline" loading={busy} onClick={() => void run("test")}>
            Send test to me
          </Button>
          <Button type="button" size="compact" variant="outline" loading={busy} onClick={() => void run("draft")}>
            Save draft
          </Button>
          <Button type="button" size="compact" loading={busy} onClick={() => void run("queue")}>
            {scheduledFor ? "Schedule campaign" : "Send now"}
          </Button>
        </div>
        {preview ? (
          <pre className="mt-3 whitespace-pre-wrap rounded-md border border-[var(--issm-line)] bg-[var(--issm-surface-muted)] p-2 text-[12px]">
            {preview}
          </pre>
        ) : null}
        {message ? <p className="mt-2 m-0 text-[12px] text-[var(--issm-ink)]">{message}</p> : null}
        {error ? <AdmissionsErrorState title="Email campaign" description={error} /> : null}
      </AdmissionsSectionCard>

      <AdmissionsSectionCard title="Campaign history" description="Pause, resume, or cancel pending sends.">
        {campaigns.length === 0 ? (
          <AdmissionsEmptyState title="No campaigns yet" description="Queued campaigns appear here after the first send." />
        ) : (
          <ul className="m-0 list-none space-y-2 p-0">
            {campaigns.map((campaign) => (
              <li key={campaign.id} className="rounded-md border border-[var(--issm-line)] p-2 text-[12px]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="m-0 font-semibold text-[var(--issm-ink)]">{campaign.name}</p>
                    <p className="m-0 text-[var(--issm-muted)]">
                      {campaign.status} · eligible {campaign.eligible_count} · queued {campaign.queued_count} ·{" "}
                      {formatDisplayDateTime(campaign.created_at)}
                    </p>
                  </div>
                  <div className="flex gap-1">
                    <Button type="button" size="row" variant="outline" onClick={() => void run("pause", { campaignId: campaign.id })}>
                      Pause
                    </Button>
                    <Button type="button" size="row" variant="outline" onClick={() => void run("resume", { campaignId: campaign.id })}>
                      Resume
                    </Button>
                    <Button type="button" size="row" variant="destructive" onClick={() => void run("cancel", { campaignId: campaign.id })}>
                      Cancel
                    </Button>
                  </div>
                </div>
                <CampaignReportPanel
                  channel="EMAIL"
                  campaignId={campaign.id}
                  endpoint="/api/admissions/communications/email-campaigns"
                />
              </li>
            ))}
          </ul>
        )}
      </AdmissionsSectionCard>
    </div>
  );
}
