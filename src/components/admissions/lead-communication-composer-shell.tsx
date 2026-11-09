"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { AdmissionsModal } from "@/components/admissions/ui";
import {
  AdmissionsField,
  admissionsTextareaClassName,
} from "@/components/admissions/ui/field";

/**
 * Gated in-app messaging shell for WhatsApp Business Platform preparation.
 * Does not claim delivery. Free-text Send stays disabled even when the
 * institution channel is configured — server send today is template-only via
 * Automation. wa.me remains the staff fallback and is not a CRM “sent” event.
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
  /**
   * True when Automation → Channels has WHATSAPP enabled with secrets present.
   * Does not unlock free-text Graph send from this shell.
   */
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
          ? `Draft for ${studentName}. Channel credentials are present; in-app free-text send is not enabled yet.`
          : `In-app ${channelLabel} Business messaging is not configured for this institution yet.`
      }
      footer={
        <>
          <Button type="button" size="sm" variant="ghost" onClick={onClose}>
            Close
          </Button>
          <Button
            type="button"
            size="sm"
            disabled
            title={
              providerConfigured
                ? "Free-text Business send is not wired — use Automation templates or Open WhatsApp"
                : "Provider send is not available"
            }
          >
            Send unavailable
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <p
          className="m-0 rounded-[var(--issm-radius-control)] border border-[var(--issm-amber)]/40 bg-[var(--issm-amber)]/10 px-3 py-2 text-[13px] text-[var(--issm-ink)]"
          role="status"
        >
          {providerConfigured ? (
            <>
              Business channel is configured. Template sends run through Automation workers — this
              composer will not mark messages as delivered. Use <strong>Open WhatsApp</strong> for
              the personal chat fallback.
            </>
          ) : (
            <>
              Use <strong>Open WhatsApp</strong> for the external chat fallback. Configure Meta
              credentials under Automation → Channels (Lead Ops) before Business Platform send is
              available. This composer will not simulate delivery.
            </>
          )}
        </p>
        <AdmissionsField id="lead-composer-body" label="Message draft">
          <textarea
            id="lead-composer-body"
            className={admissionsTextareaClassName}
            rows={5}
            value={body}
            onChange={(event) => setBody(event.target.value)}
            placeholder="Draft only — not sent from this shell"
          />
        </AdmissionsField>
        <AdmissionsField id="lead-composer-attach" label="Attachment (draft only)">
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
