"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { AdmissionsModal } from "@/components/admissions/ui";
import {
  AdmissionsField,
  admissionsTextareaClassName,
} from "@/components/admissions/ui/field";

/**
 * Gated in-app messaging shell for future WhatsApp Business Platform.
 * Does not claim delivery. Send stays disabled until a verified provider is wired.
 */
export function LeadCommunicationComposerShell({
  open,
  onClose,
  studentName,
  channelLabel = "WhatsApp",
  providerConfigured = false,
}: {
  open: boolean;
  onClose: () => void;
  studentName: string;
  channelLabel?: string;
  /** Only true when authenticated Business Platform sending is verified. */
  providerConfigured?: boolean;
}) {
  const [body, setBody] = useState("");
  if (!open) return null;

  return (
    <AdmissionsModal
      open={open}
      onClose={onClose}
      title={`Compose ${channelLabel}`}
      description={
        providerConfigured
          ? `Message ${studentName} through the connected business channel.`
          : `In-app ${channelLabel} Business messaging is not configured for this institution yet.`
      }
      footer={
        <>
          <Button type="button" size="sm" variant="ghost" onClick={onClose}>
            Close
          </Button>
          <Button type="button" size="sm" disabled title="Provider send is not available">
            Send unavailable
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        {!providerConfigured ? (
          <p
            className="m-0 rounded-[var(--issm-radius-control)] border border-[var(--issm-amber)]/40 bg-[var(--issm-amber)]/10 px-3 py-2 text-[13px] text-[var(--issm-ink)]"
            role="status"
          >
            Use Open WhatsApp for the external chat fallback. Official Business Platform send
            remains a later communication wave — this composer will not simulate delivery.
          </p>
        ) : null}
        <AdmissionsField id="lead-composer-body" label="Message">
          <textarea
            id="lead-composer-body"
            className={admissionsTextareaClassName}
            rows={5}
            value={body}
            onChange={(event) => setBody(event.target.value)}
            placeholder="Draft message (not sent from this shell unless a provider is connected)"
          />
        </AdmissionsField>
        <AdmissionsField id="lead-composer-attach" label="Attachment (optional)">
          <input
            id="lead-composer-attach"
            type="file"
            disabled={!providerConfigured}
            className="block w-full text-[13px] text-[var(--issm-muted)]"
          />
        </AdmissionsField>
      </div>
    </AdmissionsModal>
  );
}
