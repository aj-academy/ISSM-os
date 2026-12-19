"use client";

import { useState } from "react";
import { Copy, Mail, Phone } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  writeLeadPostCallPending,
  type LeadPostCallPending,
} from "@/components/admissions/lead-list-call-outcome-modal";
import { logLeadChannelInitiationAction } from "@/server/actions/admissions-leads";
import { telHref, whatsappHref } from "@/lib/admissions/lead-contact-hrefs";
import type { AdmissionLeadStatus } from "@/types/admissions";
import { cn } from "@/lib/utils";

export { telHref, whatsappHref } from "@/lib/admissions/lead-contact-hrefs";

function createChannelRequestId() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `ch-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

async function logChannelInitiation(
  institutionId: string,
  leadId: string,
  channel: "PHONE" | "WHATSAPP" | "EMAIL",
): Promise<{ ok: true } | { ok: false; message: string }> {
  const formData = new FormData();
  formData.set("institutionId", institutionId);
  formData.set("leadId", leadId);
  formData.set("channel", channel);
  formData.set("clientManaged", "true");
  formData.set("clientRequestId", createChannelRequestId());
  try {
    const res = await logLeadChannelInitiationAction(formData);
    return res.ok ? { ok: true } : { ok: false, message: res.message };
  } catch {
    return { ok: false, message: "Could not record channel initiation activity." };
  }
}

/** Brand WhatsApp glyph (green fill — not Lucide MessageCircle). */
export function WhatsAppBrandIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={cn("h-4 w-4", className)} aria-hidden>
      <path
        fill="#25D366"
        d="M20.5 3.5A11 11 0 0 0 2.1 16.8L1 22.5l5.8-1.1A11 11 0 0 0 20.5 3.5Zm-8.5 17a9.1 9.1 0 0 1-4.6-1.3l-.3-.2-3.4.7.7-3.3-.2-.3A9.1 9.1 0 1 1 12 20.5Zm5-6.8c-.3-.1-1.6-.8-1.8-.9s-.4-.1-.6.1-.7.9-.8 1-.3.2-.6.1a7.4 7.4 0 0 1-2.2-1.4 8.2 8.2 0 0 1-1.5-1.9c-.2-.3 0-.4.1-.6l.4-.5.2-.3a.5.5 0 0 0 0-.5c0-.1-.6-1.4-.8-1.9s-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.8 11.9 11.9 0 0 0 4.6 4 15 15 0 0 0 1.5.6 3.6 3.6 0 0 0 1.7.1 2.7 2.7 0 0 0 1.8-1.2 2.2 2.2 0 0 0 .2-1.2c-.1-.1-.3-.2-.6-.3Z"
      />
    </svg>
  );
}

const iconBtn =
  "h-11 w-11 shrink-0 px-0 min-[1025px]:h-8 min-[1025px]:w-8";

/**
 * Lead Desk contact actions.
 * Prefer in-app WhatsApp/email composers when callbacks are provided.
 * Call uses tel:; returning to the tab opens the Lead list call-outcome modal host.
 */
export function LeadListContactActions({
  institutionId,
  leadId,
  mobile,
  email,
  leadLabel,
  leadStatus,
  layout = "icons",
  className,
  showCopy = true,
  showEmail = true,
  onWhatsAppCompose,
  onEmailCompose,
  onCallDialed,
}: {
  institutionId: string;
  leadId: string;
  mobile: string;
  email?: string | null;
  leadLabel?: string;
  leadStatus?: AdmissionLeadStatus;
  layout?: "icons" | "mobile-priority";
  className?: string;
  showCopy?: boolean;
  showEmail?: boolean;
  onWhatsAppCompose?: () => void;
  onEmailCompose?: () => void;
  onCallDialed?: (pending: LeadPostCallPending) => void;
}) {
  const [copied, setCopied] = useState(false);
  const [channelError, setChannelError] = useState<string | null>(null);
  const tel = telHref(mobile);
  const wa = whatsappHref(mobile);
  const hasEmail = Boolean(email?.trim());

  async function recordChannel(channel: "PHONE" | "WHATSAPP" | "EMAIL") {
    setChannelError(null);
    const res = await logChannelInitiation(institutionId, leadId, channel);
    if (!res.ok) {
      setChannelError(res.message);
    }
  }

  function beginPhoneCall() {
    if (leadLabel && leadStatus) {
      const pending: LeadPostCallPending = {
        leadId,
        institutionId,
        leadLabel,
        leadStatus,
        mobile,
        startedAt: Date.now(),
      };
      writeLeadPostCallPending(pending);
      onCallDialed?.(pending);
    }
    void recordChannel("PHONE");
  }

  async function copyNumber() {
    try {
      await navigator.clipboard.writeText(mobile.trim());
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  }

  function handleWhatsApp() {
    if (onWhatsAppCompose) {
      // Channel initiation is recorded when staff opens WhatsApp from the composer.
      onWhatsAppCompose();
      return;
    }
    void recordChannel("WHATSAPP");
    if (wa) window.open(wa, "_blank", "noopener,noreferrer");
  }

  function handleEmail() {
    void recordChannel("EMAIL");
    if (onEmailCompose) {
      onEmailCompose();
      return;
    }
    // Prefer window.open so CRM shells never hard-navigate via location.href assignment.
    if (hasEmail) window.open(`mailto:${email}`, "_blank", "noopener,noreferrer");
  }

  if (layout === "mobile-priority") {
    return (
      <div className={cn("flex flex-col gap-1", className)}>
        <div className="flex flex-wrap items-center gap-2">
          {tel ? (
            <Button asChild size="sm" className="min-h-11">
              <a href={tel} onClick={beginPhoneCall}>
                <Phone className="mr-1.5 h-3.5 w-3.5 text-[#0f766e]" aria-hidden />
                Call
              </a>
            </Button>
          ) : (
            <Button type="button" size="sm" disabled className="min-h-11">
              Call unavailable
            </Button>
          )}
          {showCopy ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="min-h-11"
              onClick={() => void copyNumber()}
              disabled={!mobile.trim()}
              title="Copy number for desktop diallers"
            >
              <Copy className="mr-1.5 h-3.5 w-3.5" aria-hidden />
              {copied ? "Copied" : "Copy"}
            </Button>
          ) : null}
          {wa || onWhatsAppCompose ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="min-h-11"
              onClick={handleWhatsApp}
            >
              <WhatsAppBrandIcon className="mr-1.5 h-3.5 w-3.5" />
              WhatsApp
            </Button>
          ) : null}
          {showEmail && (hasEmail || onEmailCompose) ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="min-h-11"
              onClick={handleEmail}
              disabled={!hasEmail && !onEmailCompose}
            >
              <Mail className="mr-1.5 h-3.5 w-3.5 text-[#2563eb]" aria-hidden />
              Email
            </Button>
          ) : null}
        </div>
        {channelError ? (
          <p className="m-0 text-xs text-red-700" role="alert">
            {channelError}
          </p>
        ) : null}
      </div>
    );
  }

  return (
    <div className={cn("flex flex-col gap-0.5", className)}>
      <div className="flex flex-nowrap items-center gap-0.5">
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className={cn(iconBtn, "text-[#25D366] hover:bg-[#25D366]/10 hover:text-[#128C7E]")}
          title={onWhatsAppCompose ? "Compose WhatsApp in ISSM" : "WhatsApp"}
          disabled={!wa && !onWhatsAppCompose}
          onClick={handleWhatsApp}
        >
          <WhatsAppBrandIcon />
          <span className="sr-only">WhatsApp</span>
        </Button>
        {tel ? (
          <Button
            asChild
            size="sm"
            variant="ghost"
            className={cn(iconBtn, "text-[#0f766e] hover:bg-teal-50 hover:text-[#0f766e]")}
            title="Call (opens phone dialer)"
          >
            <a href={tel} onClick={beginPhoneCall}>
              <Phone className="h-4 w-4" aria-hidden />
              <span className="sr-only">Call</span>
            </a>
          </Button>
        ) : (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className={cn(iconBtn, "text-[#0f766e]")}
            title="Call unavailable"
            disabled
          >
            <Phone className="h-4 w-4" aria-hidden />
            <span className="sr-only">Call unavailable</span>
          </Button>
        )}
        {showCopy ? (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className={cn(iconBtn, "text-[#64748b] hover:bg-slate-100 hover:text-[#475569]")}
            title={copied ? "Number copied" : "Copy phone number"}
            disabled={!mobile.trim()}
            onClick={() => void copyNumber()}
          >
            <Copy className="h-3.5 w-3.5" aria-hidden />
            <span className="sr-only">{copied ? "Number copied" : "Copy phone number"}</span>
          </Button>
        ) : null}
        {showEmail ? (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className={cn(iconBtn, "text-[#2563eb] hover:bg-blue-50 hover:text-[#1d4ed8]")}
            title={onEmailCompose ? "Compose email in ISSM" : "Email"}
            disabled={!hasEmail && !onEmailCompose}
            onClick={handleEmail}
          >
            <Mail className="h-3.5 w-3.5" aria-hidden />
            <span className="sr-only">Email</span>
          </Button>
        ) : null}
      </div>
      {channelError ? (
        <span className="text-[11px] text-red-700" role="alert">
          {channelError}
        </span>
      ) : null}
    </div>
  );
}
