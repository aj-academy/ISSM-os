"use client";

import { useState } from "react";
import { Copy, Mail, MessageCircle, Phone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { logLeadChannelInitiationAction } from "@/server/actions/admissions-leads";
import { telHref, whatsappHref } from "@/lib/admissions/lead-contact-hrefs";
import { cn } from "@/lib/utils";

export { telHref, whatsappHref } from "@/lib/admissions/lead-contact-hrefs";

function logChannelInitiation(
  institutionId: string,
  leadId: string,
  channel: "PHONE" | "WHATSAPP" | "EMAIL",
) {
  const formData = new FormData();
  formData.set("institutionId", institutionId);
  formData.set("leadId", leadId);
  formData.set("channel", channel);
  void logLeadChannelInitiationAction(formData);
}

const iconBtn =
  "h-11 w-11 shrink-0 px-0 min-[1025px]:h-8 min-[1025px]:w-8";

/**
 * Lead Desk contact actions.
 * Prefer in-app WhatsApp/email composers when callbacks are provided.
 * Call uses tel: (does not mark the call completed).
 */
export function LeadListContactActions({
  institutionId,
  leadId,
  mobile,
  email,
  layout = "icons",
  className,
  onWhatsAppCompose,
  onEmailCompose,
}: {
  institutionId: string;
  leadId: string;
  mobile: string;
  email?: string | null;
  layout?: "icons" | "mobile-priority";
  className?: string;
  onWhatsAppCompose?: () => void;
  onEmailCompose?: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const tel = telHref(mobile);
  const wa = whatsappHref(mobile);
  const hasEmail = Boolean(email?.trim());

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
    logChannelInitiation(institutionId, leadId, "WHATSAPP");
    if (wa) window.open(wa, "_blank", "noopener,noreferrer");
  }

  function handleEmail() {
    logChannelInitiation(institutionId, leadId, "EMAIL");
    if (onEmailCompose) {
      onEmailCompose();
      return;
    }
    // Prefer window.open so CRM shells never hard-navigate via location.href assignment.
    if (hasEmail) window.open(`mailto:${email}`, "_blank", "noopener,noreferrer");
  }

  if (layout === "mobile-priority") {
    return (
      <div className={cn("flex flex-wrap items-center gap-2", className)}>
        {tel ? (
          <Button asChild size="sm" className="min-h-11">
            <a
              href={tel}
              onClick={() => logChannelInitiation(institutionId, leadId, "PHONE")}
            >
              <Phone className="mr-1.5 h-3.5 w-3.5" aria-hidden />
              Call
            </a>
          </Button>
        ) : (
          <Button type="button" size="sm" disabled className="min-h-11">
            Call unavailable
          </Button>
        )}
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
        {wa || onWhatsAppCompose ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="min-h-11"
            onClick={handleWhatsApp}
          >
            <MessageCircle className="mr-1.5 h-3.5 w-3.5" aria-hidden />
            WhatsApp
          </Button>
        ) : null}
        {hasEmail || onEmailCompose ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="min-h-11"
            onClick={handleEmail}
            disabled={!hasEmail && !onEmailCompose}
          >
            <Mail className="mr-1.5 h-3.5 w-3.5" aria-hidden />
            Email
          </Button>
        ) : null}
      </div>
    );
  }

  return (
    <div className={cn("flex flex-nowrap items-center gap-0.5", className)}>
      <Button
        type="button"
        size="sm"
        variant="ghost"
        className={iconBtn}
        title={onWhatsAppCompose ? "Compose WhatsApp in ISSM" : "WhatsApp"}
        disabled={!wa && !onWhatsAppCompose}
        onClick={handleWhatsApp}
      >
        <MessageCircle className="h-3.5 w-3.5" aria-hidden />
        <span className="sr-only">WhatsApp</span>
      </Button>
      {tel ? (
        <Button asChild size="sm" variant="ghost" className={iconBtn} title="Call (opens phone dialer)">
          <a
            href={tel}
            onClick={() => logChannelInitiation(institutionId, leadId, "PHONE")}
          >
            <Phone className="h-3.5 w-3.5" aria-hidden />
            <span className="sr-only">Call</span>
          </a>
        </Button>
      ) : (
        <Button type="button" size="sm" variant="ghost" className={iconBtn} title="Call unavailable" disabled>
          <Phone className="h-3.5 w-3.5" aria-hidden />
          <span className="sr-only">Call unavailable</span>
        </Button>
      )}
      <Button
        type="button"
        size="sm"
        variant="ghost"
        className={iconBtn}
        title={copied ? "Number copied" : "Copy phone number"}
        disabled={!mobile.trim()}
        onClick={() => void copyNumber()}
      >
        <Copy className="h-3.5 w-3.5" aria-hidden />
        <span className="sr-only">{copied ? "Number copied" : "Copy phone number"}</span>
      </Button>
      <Button
        type="button"
        size="sm"
        variant="ghost"
        className={iconBtn}
        title={onEmailCompose ? "Compose email in ISSM" : "Email"}
        disabled={!hasEmail && !onEmailCompose}
        onClick={handleEmail}
      >
        <Mail className="h-3.5 w-3.5" aria-hidden />
        <span className="sr-only">Email</span>
      </Button>
    </div>
  );
}
